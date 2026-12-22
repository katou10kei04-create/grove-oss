import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm,symlink,readFile,copyFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname,resolve,win32} from 'node:path';
import {once} from 'node:events';
import {request} from 'node:http';
import {createProductionServer} from '../server/start.ts';
import {createRequire,syncBuiltinESMExports} from 'node:module';
import {execFileSync} from 'node:child_process';

test('production entry confines static files and APIs and ignores ambient live configuration',async()=>{
 const base=resolve(tmpdir()),root=await mkdtemp(join(base,'grove-distribution-'));
 let server;
 try {
  await mkdir(join(root,'web'));
  await writeFile(join(root,'web/index.html'),'<h1>grove</h1>');
  await writeFile(join(root,'web/.env'),'PRIVATE_MARKER');
  await writeFile(join(root,'outside.txt'),'PRIVATE_MARKER');
  await mkdir(join(root,'private'));
  await writeFile(join(root,'private/secret.js'),'PRIVATE_MARKER');
  await symlink(join(root,'private'),join(root,'web/escape'),'junction');
  await writeFile(join(root,'.env.local'),'GROVE_GITHUB_LIVE_ENABLED=true');
  const before=process.env.GROVE_GITHUB_LIVE_ENABLED;
  process.env.GROVE_GITHUB_LIVE_ENABLED='true';
  try {server=await createProductionServer(root);} finally {if(before===undefined) delete process.env.GROVE_GITHUB_LIVE_ENABLED;else process.env.GROVE_GITHUB_LIVE_ENABLED=before;}
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const url='http://127.0.0.1:'+server.address().port;
  assert.match(await (await fetch(url)).text(),/grove/);
  assert.equal((await fetch(url,{method:'HEAD'})).status,200);
  assert.equal(await (await fetch(url,{method:'HEAD'})).text(),'');
  assert.equal((await fetch(url,{method:'POST'})).status,405);
  for(const path of ['/web/.env','/%2e%2e%5coutside.txt','/.env','/outside.txt','/C:%5csecret','/node_modules/test.js','/escape/secret.js','/%zz']) assert.notEqual((await fetch(url+path)).status,200,path);
  assert.equal((await fetch(url,{headers:{Origin:'https://invalid.test'}})).status,403);
  assert.equal(await new Promise((resolve,reject)=>{const req=request(url,{headers:{Host:'evil.test'}},res=>{res.resume();resolve(res.statusCode);});req.on('error',reject);req.end();}),403);
  const headers={'Content-Type':'application/json','X-Grove-Request':'1'};
  const status=await fetch(url+'/api/github/status',{method:'POST',headers,body:'{}'});
  assert.equal((await status.json()).liveConfigured,false);
  assert.equal((await fetch(url+'/api/github/start',{method:'POST',headers,body:JSON.stringify({mode:'live'})})).status,409);
  assert.equal((await fetch(url+'/api/github/status',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).status,403);
 } finally {
  if(server?.listening){server.close();server.closeAllConnections();await once(server,'close');}
  assert.equal(dirname(root),base);assert.ok(root.includes('grove-distribution-'));
  await rm(root,{recursive:true,force:true});
 }
});

test('static URL rejects Windows UNC and special paths before any filesystem access',async()=>{
 const base=resolve(tmpdir()),root=await mkdtemp(join(base,'grove-static-boundary-'));
 const fs=createRequire(import.meta.url)('node:fs/promises');
 const originals=Object.fromEntries(['realpath','stat','readFile'].map(name=>[name,fs[name]]));
 const calls=[];
 let server;
 try {
  await mkdir(join(root,'web'));
  await writeFile(join(root,'web/index.html'),'normal index');
  await writeFile(join(root,'web/日本語.js'),'// local Japanese asset');
  server=await createProductionServer(root);
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const port=server.address().port;
  const raw=path=>new Promise((resolve,reject)=>{
   const req=request({hostname:'127.0.0.1',port,path},res=>{res.resume();res.on('end',()=>resolve(res.statusCode));});
   req.on('error',reject);req.end();
  });
  // No input in this interval can reach native fs, even with the old vulnerable code.
  for(const name of Object.keys(originals)) fs[name]=async path=>{calls.push({operation:name,path:String(path)});throw new Error('Synthetic filesystem boundary interception');};
  syncBuiltinESMExports();
  try {
   for(const path of ['///grove-review.invalid/share/probe.js','/%2f%2fgrove-review.invalid/share/probe.js','//grove-review.invalid/share/probe.js','/%2fgrove-review.invalid/share/probe.js','/%5c%5cgrove-review.invalid/share/probe.js','/C:%5cprobe.js','/assets/../probe.js','/assets//probe.js','/assets./probe.js','/assets%20/probe.js','/NUL.js','/COM1.js','/CONOUT$.js','/%00probe.js','/%zz'])
    assert.equal(await raw(path),404,path);
  } finally {
   for(const [name,fn] of Object.entries(originals)) fs[name]=fn;
   syncBuiltinESMExports();
  }
  assert.deepEqual(calls,[],'Rejected URL must not reach realpath/stat/readFile');
  assert.equal(await raw('/'),200);
  assert.equal(await raw('/'+encodeURIComponent('日本語.js')),200);
  const status=await fetch(`http://127.0.0.1:${port}/api/github/status`,{method:'POST',headers:{'Content-Type':'application/json','X-Grove-Request':'1'},body:'{}'});
  assert.equal(status.status,200);
 } finally {
  for(const [name,fn] of Object.entries(originals)) fs[name]=fn;
  syncBuiltinESMExports();
  if(server?.listening){const closed=once(server,'close');server.close();server.closeAllConnections();await closed;}
  assert.equal(dirname(root),base);await rm(root,{recursive:true,force:true});
 }
});

test('START preserves success and failure exit codes through pause in both launch modes',{skip:process.platform!=='win32'},async()=>{
 const base=resolve(tmpdir()),root=await mkdtemp(join(base,'grove-start-exit-'));
 const holder=(await import('node:net')).createServer();
 try {
  await copyFile(new URL('../START.cmd',import.meta.url),join(root,'START.cmd'));
  await mkdir(join(root,'app'));
  await writeFile(join(root,'app/server.mjs'),`
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {createServer} from 'node:net';
switch(process.env.GROVE_TEST_MODE) {
 case 'git': try {execFileSync('git',['--no-lazy-fetch','--version'],{stdio:'pipe',windowsHide:true});} catch {process.exit(1);} break;
 case 'config': try {readFileSync(process.env.GROVE_CONFIG_FILE);} catch {process.exit(1);} break;
 case 'port': {const server=createServer();server.on('error',()=>{process.exitCode=1;});server.listen(Number(process.env.GROVE_TEST_PORT),'127.0.0.1',()=>server.close());break;}
 default: process.exit(Number(process.env.GROVE_TEST_EXIT));
}
`);
  holder.listen(0,'127.0.0.1');await once(holder,'listening');
  const env={...process.env,PATH:dirname(process.execPath)+';'+process.env.SystemRoot+'\\System32',GROVE_CONFIG_FILE:join(root,'missing config.env'),GROVE_TEST_PORT:String(holder.address().port)};
  function run(extra={}) {
   try {execFileSync(process.env.ComSpec || 'cmd.exe',['/d','/c','START.cmd'],{cwd:root,env:{...env,...extra},input:'\r\n',stdio:'pipe',windowsHide:true,timeout:10000});return 0;}
   catch(error){assert.equal(error.signal,null,'START must terminate rather than wait indefinitely');return error.status;}
  }
  const actual={normal:run({GROVE_TEST_EXIT:'0'}),failure:run({GROVE_TEST_EXIT:'7'}),port:run({GROVE_TEST_MODE:'port'}),git:run({GROVE_TEST_MODE:'git'}),config:run({GROVE_TEST_MODE:'config'}),node:run({PATH:process.env.SystemRoot+'\\System32'})};
  // An empty app directory chooses the existing development branch, without Vite/npm.
  await rm(join(root,'app/server.mjs'));
  await mkdir(join(root,'node_modules/vite/bin'),{recursive:true});
  await writeFile(join(root,'node_modules/vite/bin/vite.js'),'process.exit(9);');
  actual.development=run();
  assert.deepEqual(actual,{normal:0,failure:7,port:1,git:1,config:1,node:1,development:9});
 } finally {
  if(holder.listening){const closed=once(holder,'close');holder.close();await closed;}
  assert.equal(dirname(root),base);await rm(root,{recursive:true,force:true});
 }
});

test('package preflight distinguishes parent segments from dot-prefixed children without writing',async()=>{
 const source=await readFile(new URL('../scripts/package.mjs',import.meta.url),'utf8');
 // Execute the actual pre-mkdir preflight, with synthetic Windows paths and all
 // filesystem/Git operations replaced. Never import the build/mutation portion.
 const begin=source.indexOf('const root='),end=source.indexOf('await mkdir(out);');
 assert.ok(begin>=0 && end>begin);
 const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
 const preflight=new AsyncFunction('process','fileURLToPath','moduleUrl','resolve','relative','isAbsolute','realpath','join','dirname','basename','sep','execFileSync',source.slice(begin,end).replaceAll('import.meta.url','moduleUrl')+'\nreturn out;');
 const root='C:\\synthetic\\grove\\';
 async function allowed(target,physicalParent) {
  const reads=[];
  try {
   await preflight({argv:['node','package.mjs',target],platform:'win32'},()=>root,'file:///synthetic/grove/scripts/package.mjs',win32.resolve,win32.relative,win32.isAbsolute,async p=>{reads.push(p);return physicalParent && p===win32.dirname(win32.resolve(target)) ? physicalParent:p;},win32.join,win32.dirname,win32.basename,'\\',(_cmd,args)=>args.includes('status') ? '':'f'.repeat(40));
   return {allowed:true,reads};
  } catch {return {allowed:false,reads};}
 }
 const cases=[
  ['C:\\synthetic\\grove',false],
  ['C:\\synthetic\\grove\\release',false],
  ['C:\\synthetic\\grove\\..distribution',false],
  ['c:\\SYNTHETIC\\grove\\..candidate',false],
  ['C:\\synthetic\\elsewhere\\..\\grove\\..distribution',false],
  ['C:\\synthetic\\release',true],
  ['C:\\synthetic\\..distribution',true],
  ['D:\\local\\日本語 空白',true],
  ['\\\\grove-review.invalid\\share\\release',false],
  ['\\\\?\\C:\\local\\release',false],
  ['C:relative-release',false],
  ['\\root-relative-release',false],
  ['C:\\local\\NUL',false],
  ['C:\\local\\release.',false],
  ['C:\\local\\release:stream',false]
 ];
 const actual=[],unsafeReads=[];
 for(const [target,expected] of cases) {
  const result=await allowed(target);
  actual.push([target,result.allowed]);
  if(!expected) unsafeReads.push(...result.reads.filter(p=>p.startsWith('\\\\')));
 }
 actual.push(['physical child', (await allowed('C:\\outside\\..distribution','C:\\synthetic\\grove')).allowed]);
 assert.deepEqual(actual,[...cases,['physical child',false]]);
 assert.deepEqual(unsafeReads,[],'UNC preflight must not reach filesystem');
});

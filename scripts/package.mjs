import {execFileSync} from 'node:child_process';
import {readFile,writeFile,mkdir,cp,readdir,lstat,realpath} from 'node:fs/promises';
import {resolve,join,relative,isAbsolute,dirname,basename,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {build} from 'vite';
import react from '@vitejs/plugin-react';
const root=fileURLToPath(new URL('../',import.meta.url));
if(!process.argv[2]) throw new Error('新規の外部出力フォルダを指定してください。');
const input=process.argv[2];
// Only ordinary local Windows paths: reject UNC/device/drive-relative paths
// before realpath can consult a share or a Windows device namespace.
if(process.platform === 'win32' && (
 /^[\\/]/.test(input) || /^[A-Za-z]:(?![\\/])/.test(input) ||
 /[\x00-\x1f\x7f:<>"|?*]/.test(input.replace(/^[A-Za-z]:[\\/]/,'')) ||
 input.split(/[\\/]/).some(p=>p !== '.' && p !== '..' && (/[. ]$/.test(p) || /^(con|prn|aux|nul|com[0-9¹²³]+|lpt[0-9¹²³]+|conin\$|conout\$)(\.|$)/i.test(p)))
)) throw new Error('通常のローカル出力先を指定してください。');
const outside=path=>path === '..' || path.startsWith('..'+sep) || isAbsolute(path);
const out=resolve(input), rel=relative(root,out);
if(!outside(rel)) throw new Error('開発フォルダ外を指定してください。');
const physical=relative(await realpath(root),join(await realpath(dirname(out)),basename(out)));
if(!outside(physical)) throw new Error('リンク先も開発フォルダ外を指定してください。');
const git=(...args)=>execFileSync('git',['-C',root,...args],{encoding:'utf8',windowsHide:true}).trim();
const sourceSha=git('rev-parse','HEAD');
if(git('status','--porcelain')) throw new Error('コミット済みのcleanなソースから生成してください。');
await mkdir(out); // Existing output is never overwritten.
const stage=join(out,'grove'); await mkdir(stage);
const common={root,configFile:false,envDir:false,logLevel:'warn',mode:'distribution'};
const frontend=await build({...common,plugins:[react()],build:{outDir:join(stage,'web'),emptyOutDir:false}});
const webFiles=new Set(['web/grove.svg',...([frontend].flat().flatMap(r=>r.output ?? []).map(f=>'web/'+f.fileName))]);
await build({...common,publicDir:false,build:{ssr:join(root,'server/start.ts'),outDir:join(stage,'app'),emptyOutDir:false,rolldownOptions:{output:{entryFileNames:'server.mjs'}}}});
for(const [from,to] of [['START.cmd','START.cmd'],['docs/LOCAL_USE.md','README.md'],['.env.example','config.env.example']]) await cp(join(root,from),join(stage,to));
await mkdir(join(stage,'LICENSES'));
for(const name of ['react','react-dom','scheduler']) await cp(join(root,'node_modules',name,'LICENSE'),join(stage,'LICENSES',name+'.txt'));
const hash=data=>createHash('sha256').update(data).digest('hex'), files={};
async function scan(dir,prefix='') {
 for(const name of await readdir(dir)) {
  const path=join(dir,name),rel=prefix+name,meta=await lstat(path);
  if(meta.isSymbolicLink()) throw new Error('リンクは収録できません。');
  if(meta.isDirectory()) {if(!['web','app','LICENSES'].includes(rel) && !rel.startsWith('web/')) throw new Error('未知のフォルダ: '+rel);await scan(path,rel+'/');}
  else {if(!(webFiles.has(rel) || /^(app\/server\.mjs|LICENSES\/(react|react-dom|scheduler)\.txt|START\.cmd|README\.md|config\.env\.example)$/.test(rel))) throw new Error('未知のファイル: '+rel);
   const bytes=await readFile(path);
   const text=bytes.toString('utf8').replaceAll('ghu_mock_access_token_123456789','MOCK').replaceAll('ghr_mock_refresh_token_123456789','MOCK');
   if(/BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY|github_pat_[A-Za-z0-9_]+|gh[pousr]_[A-Za-z0-9_]{20,}/.test(text)) throw new Error('秘密情報候補: '+rel);
   files[rel]=hash(bytes);
  }
 }
}
await scan(stage);
const pkg=JSON.parse(await readFile(join(root,'package.json'),'utf8'));
await writeFile(join(stage,'release.json'),JSON.stringify({version:pkg.version,sourceSha,lockSha256:hash(await readFile(join(root,'package-lock.json'))),node:process.version,platform:process.platform,arch:process.arch,files},null,2));
execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command','Compress-Archive -LiteralPath $env:GROVE_PACKAGE_STAGE -DestinationPath $env:GROVE_PACKAGE_ZIP'],{windowsHide:true,env:{...process.env,GROVE_PACKAGE_STAGE:stage,GROVE_PACKAGE_ZIP:join(out,'grove.zip')}});
const zip=await readFile(join(out,'grove.zip'));
await writeFile(join(out,'grove.zip.sha256'),hash(zip)+'  grove.zip\n');
console.log(JSON.stringify({sourceSha,zip:join(out,'grove.zip'),bytes:zip.length,sha256:hash(zip)}));

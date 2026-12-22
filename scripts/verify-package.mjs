// Local, dependency-free acceptance checks. Both inputs must be extracted ZIPs.
import assert from 'node:assert/strict';
import {readFile, readdir, mkdtemp, writeFile, rm} from 'node:fs/promises';
import {resolve, join, dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {spawn, execFileSync} from 'node:child_process';
import {once} from 'node:events';
import {createHash} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL, fileURLToPath} from 'node:url';

if (!process.argv[2]) throw new Error('展開済み配布フォルダを指定してください。');
const folders = process.argv.slice(2).map(p => resolve(p));
const url = 'http://127.0.0.1:5173/';
const guard = pathToFileURL(resolve(dirname(fileURLToPath(import.meta.url)), '../tests/ci-network-guard.mjs')).href;
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const results = [];
const scratch = await mkdtemp(join(tmpdir(), 'grove-package-acceptance-'));
const config = join(scratch, 'personal config.env');
const configText = 'GROVE_GITHUB_LIVE_ENABLED=false\n# acceptance marker\n';
await writeFile(config, configText);
let child;

async function inventory(root) {
  const manifest = JSON.parse(await readFile(join(root, 'release.json'), 'utf8'));
  assert.match(manifest.sourceSha, /^[a-f0-9]{40}$/);
  const found = [];
  async function walk(dir, prefix = '') {
    for (const entry of await readdir(dir, {withFileTypes:true})) {
      const name = prefix + entry.name;
      assert.ok(!entry.isSymbolicLink(), name);
      if (entry.isDirectory()) await walk(join(dir, entry.name), name + '/');
      else found.push(name);
    }
  }
  await walk(root);
  assert.deepEqual(found.sort(), [...Object.keys(manifest.files), 'release.json'].sort());
  assert.ok(!found.some(p => /(^|\/)(node_modules|\.git|\.env.local)(\/|$)/.test(p)));
  for (const [name, expected] of Object.entries(manifest.files))
    assert.equal(hash(await readFile(join(root, name))), expected, name);
  return manifest;
}

async function start(root, sha) {
  let log = '';
  child = spawn(process.execPath, ['--import=' + guard, 'app/server.mjs', '--config', config], {cwd:root, windowsHide:true});
  child.stdout.on('data', b => {log += b;});
  child.stderr.on('data', b => {log += b;});
  // Wait on this child's ready message, never accept a different server's response.
  for (let i=0; i<100 && !log.includes('Ctrl+C'); i++) {
    if (child.exitCode !== null) throw new Error(log);
    await delay(50);
  }
  assert.ok(log.includes(sha) && log.includes('Ctrl+C'), log);
  assert.equal((await fetch(url)).status, 200);
  const response = await fetch(url+'api/github/status', {method:'POST', headers:{'Content-Type':'application/json','X-Grove-Request':'1'}, body:'{}'});
  assert.equal((await response.json()).liveConfigured, false);
}

async function stop() {
  if (!child) return;
  const running = child;
  child = undefined;
  if (running.exitCode !== null || running.signalCode !== null) return;
  const exited = once(running, 'exit');
  running.kill(); // Windows process termination; interactive Ctrl+C is a separate check.
  await exited;
}

try {
  let occupied = false;
  try {await fetch(url); occupied = true;} catch {}
  assert.equal(occupied, false, 'ポート5173が使用中です。既存プロセスは停止しません。');
  const manifests = [];
  for (const root of folders) manifests.push(await inventory(root));
  const sequence = folders.length > 1 ? [0, 1, 0] : [0, 0];
  for (const index of sequence) {
    await start(folders[index], manifests[index].sourceSha);
    // A second launch must fail and leave the first process available.
    let conflict;
    try {execFileSync(process.execPath, ['app/server.mjs'], {cwd:folders[index], windowsHide:true, timeout:10000, encoding:'utf8', stdio:'pipe'});}
    catch (error) {conflict = error;}
    assert.equal(conflict?.status, 1);
    assert.match(String(conflict.stderr), /EADDRINUSE/);
    assert.equal((await fetch(url)).status, 200);
    results.push({root:folders[index], sha:manifests[index].sourceSha, startup:true, conflict:true});
    await stop();
  }
  let missingGit;
  try {execFileSync(process.execPath, ['app/server.mjs'], {cwd:folders[0], env:{...process.env, PATH:dirname(process.execPath)}, windowsHide:true, timeout:10000, encoding:'utf8', stdio:'pipe'});}
  catch (error) {missingGit = error;}
  assert.equal(missingGit?.status, 1);
  assert.match(String(missingGit.stderr), /Git/);
  const missingNode = spawn(process.env.ComSpec || 'cmd.exe', ['/d','/c','START.cmd'], {cwd:folders[0], env:{...process.env, PATH:process.env.SystemRoot+'\\System32'}, windowsHide:true});
  let output = '';
  missingNode.stdout.on('data', b => {output += b;});
  missingNode.stdin.end('\n');
  const [code] = await once(missingNode, 'exit');
  assert.equal(code, 1);
  assert.match(output, /Node.js 24 or later is required/);
  assert.equal(await readFile(config, 'utf8'), configText);
  console.log(JSON.stringify({pass:true, results, inventory:true, missingGit:true, missingNode:true, externalConfigUnchanged:true}, null, 2));
} finally {
  await stop();
  assert.equal(dirname(scratch), resolve(tmpdir()));
  await rm(scratch, {recursive:true, force:true});
}

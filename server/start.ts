import { createServer } from "node:http";
import { readFile, realpath, stat } from "node:fs/promises";
import { resolve, relative, extname, dirname, isAbsolute, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { execFile } from "node:child_process";
import { promisify, parseEnv } from "node:util";
import { gitMiddleware } from "./git-api.ts";
import { githubMiddleware } from "./github-api.ts";
import { GitHubService } from "./github.ts";

export async function createProductionServer(root: string, configFile?: string) {
  const web = await realpath(resolve(root, "web"));
  const s = configFile ? parseEnv(await readFile(configFile, "utf8")) : {};
  const service = new GitHubService({liveEnabled:s.GROVE_GITHUB_LIVE_ENABLED === "true",clientId:s.GROVE_GITHUB_CLIENT_ID,appSlug:s.GROVE_GITHUB_APP_SLUG,allowedRepository:s.GROVE_GITHUB_ALLOWED_REPOSITORY,expectedAppId:s.GROVE_GITHUB_APP_ID ? Number(s.GROVE_GITHUB_APP_ID):undefined});
  const git = gitMiddleware(root), github = githubMiddleware(service);
  const types: Record<string,string> = {".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".svg":"image/svg+xml",".png":"image/png",".ico":"image/x-icon"};
  const server = createServer((req,res) => {
    const fail = (status:number) => { res.writeHead(status,{"Cache-Control":"no-store"}); res.end(); };
    const host=req.headers.host ?? "";
    if(host !== `127.0.0.1:${(server.address() as {port:number})?.port}` || req.socket.remoteAddress !== "127.0.0.1") return fail(403);
    if(req.headers.origin && req.headers.origin !== `http://${host}`) return fail(403);
    if(req.url?.startsWith("/api/git/")) return void git(req,res,()=>fail(404));
    if(req.url?.startsWith("/api/github/")) return void github(req,res,()=>fail(404));
    if(req.method !== "GET" && req.method !== "HEAD") return fail(405);
    void (async()=>{
      const path=decodeURIComponent((req.url ?? "/").split("?")[0]);
      // Validate decoded URL segments before resolve or any filesystem operation.
      // Windows can otherwise interpret extra leading slashes as a UNC/root path.
      const parts=path === "/" ? ["index.html"]:path.slice(1).split("/");
      if(!path.startsWith("/") || /[\\\x00-\x1f\x7f:<>"|?*]/.test(path) || parts.some(p=>!p || p.startsWith(".") || /[. ]$/.test(p) || /^(con|prn|aux|nul|com[0-9¹²³]+|lpt[0-9¹²³]+|conin\$|conout\$)(\.|$)/i.test(p))) return fail(404);
      const candidate=resolve(web,...parts), lexical=relative(web,candidate);
      if(!lexical || lexical === ".." || lexical.startsWith(".."+sep) || isAbsolute(lexical)) return fail(404);
      const file=await realpath(candidate);
      const inside=relative(web,file);
      if(inside.startsWith("..") || isAbsolute(inside) || !(await stat(file)).isFile()) return fail(404);
      const type=types[extname(file)]; if(!type) return fail(404);
      const bytes=await readFile(file);
      res.writeHead(200,{"Content-Type":type,"X-Content-Type-Options":"nosniff","Cache-Control":"no-store"});
      res.end(req.method === "HEAD" ? undefined:bytes);
    })().catch(()=>{if(!res.headersSent) fail(404); else res.destroy();});
  });
  server.on("close",()=>service.dispose());
  return server;
}
async function main() {
  if(Number(process.versions.node.split(".")[0]) < 24) throw new Error("Node.js 24以降が必要です。");
  const args=process.argv.slice(2), at=args.indexOf("--config");
  if(args.some((a,i)=>a !== "--open" && a !== "--config" && !(at>=0 && i===at+1)) || (at>=0 && !args[at+1])) throw new Error("起動引数が正しくありません。");
  try { await promisify(execFile)("git",["--no-lazy-fetch","--version"],{windowsHide:true,timeout:5000,env:{...process.env,GIT_TERMINAL_PROMPT:"0",GIT_NO_LAZY_FETCH:"1"}}); }
  catch { throw new Error("対応するGitが見つかりません。Git for WindowsとPATHを確認してください。"); }
  const root=resolve(dirname(fileURLToPath(import.meta.url)),"..");
  const version=JSON.parse(await readFile(resolve(root,"release.json"),"utf8"));
  const server=await createProductionServer(root,at>=0 ? args[at+1]:undefined);
  server.on("error",e=>{ console.error("起動できません。ポート5173の競合・設定を確認してください。",(e as NodeJS.ErrnoException).code); process.exitCode=1; });
  server.listen(5173,"127.0.0.1",()=>{
    console.log(`grove ${version.version} / ${version.sourceSha}\nhttp://127.0.0.1:5173/\nCtrl+Cで停止します。`);
    if(args.includes("--open")) execFile("cmd.exe",["/d","/c","start","","http://127.0.0.1:5173/"],{windowsHide:true},e=>{if(e) console.error("ブラウザーで表示URLを開いてください。");});
  });
  const stop=()=>{server.close();server.closeAllConnections();};
  process.on("SIGINT",stop); process.on("SIGTERM",stop);
}
if(process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  void main().catch(e=>{console.error(e instanceof Error ? e.message:"起動できません。");process.exitCode=1;});

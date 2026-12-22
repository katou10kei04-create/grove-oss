import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import GitHubDetails from "../src/GitHubDetails.tsx";
import type { GitHubPR, GitHubRepo, GitHubResult } from "../src/github-types.ts";
import "../src/styles.css";
import "../src/local.css";
import "../src/github.css";

// All data, transport and clipboard operations are synthetic in this test page.
const root = createRoot(document.getElementById("fixture")!);
const repo: GitHubRepo = { id: 1, fullName: "grove-demo-org/grove", description: "Synthetic", private: true,
  defaultBranch: "main", url: "https://github.com/grove-demo-org/grove", archived: false };
type Scenario = "live" | "mock" | "stale" | "error" | "missing" | "expires" | "loading" | "closedDraft";
type ClipboardMode = "success" | "denied" | "missing" | "pending";
let scenario: Scenario = "live", clipboardMode: ClipboardMode = "success", generation = 0, selected = 41;
const pending: { resolve: () => void; reject: (error: Error) => void }[] = [];
const writes: string[] = [], completed: string[] = [], calls: string[] = [];
let fetchedAt = 0;
const shaFor = (number: number) => number === 41 ? "0123456789abcdef0123456789abcdef01234567" : "fedcba9876543210fedcba9876543210fedcba98";
const copyStub = { async writeText(value: string) {
  writes.push(value);
  if (clipboardMode === "denied") throw new Error("synthetic clipboard denied");
  if (clipboardMode === "pending") await new Promise<void>((resolve, reject) => { pending.push({resolve, reject}); });
  completed.push(value);
} };
function setClipboard(mode: ClipboardMode) {
  clipboardMode = mode;
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: mode === "missing" ? undefined : copyStub });
}
window.fetch = async (url, options) => {
  const route=String(url);
  calls.push(route);
  if (route !== "/api/github/pull" && route !== "/api/github/reviews" && route !== "/api/github/comments" && route !== "/api/github/reviewComments" && route !== "/api/github/prCommits") throw new Error("Unexpected test transport: "+route);
  const {number}=JSON.parse(String(options?.body));
  const localScenario=scenario;
  if(route !== "/api/github/pull") return Response.json({data:[],source:"mock",fetchedAt:Date.now(),cached:false,stale:false,nextPage:null});
  if (localScenario === "loading") await new Promise<void>(resolve => setTimeout(resolve, 9000));
  if (localScenario === "error") return Response.json({error:{code:"OFFLINE",message:"Synthetic GET error"}},{status:503});
  const data:GitHubPR={number,title:`合成PR #${number}`,body:"PRIVATE_BODY_TEST",author:"test",updatedAt:"2026-12-16T00:00:00Z",
    headSha:localScenario === "missing" ? "12345678" : shaFor(number),baseSha:"0".repeat(40),headRef:"feature",baseRef:"main",
    url:`https://github.com/${repo.fullName}/pull/${number}`,state:localScenario === "closedDraft" ? "closed" : "open",draft:localScenario === "closedDraft",merged:false,reviewers:[],labels:[]};
  fetchedAt=Date.now();
  const result: GitHubResult<GitHubPR>={data,source:localScenario === "mock" ? "mock" : "live",fetchedAt,
    ttlMs:localScenario === "expires" ? 900 : 60_000,cached:false,stale:localScenario === "stale",nextPage:null};
  return Response.json(result);
};
function close() { flushSync(() => root.render(<div className="github-workspace"/>)); }
function render(number = selected, next: Scenario = scenario, remount = true) {
  selected = number; scenario = next;
  if (remount) generation++;
  flushSync(() => root.render(<div className="github-workspace"><GitHubDetails key={generation}
    repo={repo} selection={{kind:"pr",id:number}} onSelect={s=>{if(s.kind==="pr")render(s.id);}}
    onClose={close} local={null} onLocalCommit={()=>{}} knownRuns={[]} onRuns={()=>{}} onIndex={()=>{}} /></div>));
}
setClipboard("success");
Object.assign(window,{evidenceTest:{render,close,setClipboard,writes,completed,calls,fetchedAt:()=>fetchedAt,
  release:(reject = false)=>{const p=pending.shift();if(reject)p?.reject(new Error("synthetic delayed denial"));else p?.resolve();},shaFor}});
render();

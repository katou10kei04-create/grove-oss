import {
  branches as sampleBranches,
  commits as sampleCommits,
  pullRequests,
  runs,
} from "../src/model.ts";
import type { Branch, Commit } from "../src/model.ts";
import type { Transport } from "./github.ts";
const extraCommits: Commit[] = pullRequests
  .filter((p) => !sampleCommits.some((c) => c.pr === p.id))
  .map((p) => ({
    id: `github-pr-${p.id}`,
    sha:
      runs.find((r) => r.pr === p.id)?.sha.padEnd(40, "0") ??
      p.id.toString(16).padStart(40, "f"),
    title: p.title,
    description: p.summary,
    author: p.author,
    initials: p.initials,
    date: new Date(Date.UTC(2026, 11, 3 - p.updatedDays))
      .toISOString()
      .slice(0, 10),
    time: "11:00",
    lane: 1,
    branch: p.branch,
    parents: ["c09"],
    files: [
      {
        name: `src/components/${p.id === 37 ? "Outline" : p.id === 40 ? "NotificationSettings" : "ThemeTokens"}.tsx`,
        added: p.additions,
        removed: p.deletions,
      },
    ],
    pr: p.id,
  }));
const commits: Commit[] = [...sampleCommits, ...extraCommits];
const branches: Branch[] = [
  ...sampleBranches,
  ...extraCommits.map((c) => ({
    id: c.branch,
    name: c.branch,
    color: "#7d70b4",
    tip: c.id,
    state: "GitHubブランチ",
  })),
];
const fullSha = (id: string) =>
  commits.find((c) => c.id === id)?.sha.padEnd(40, "0") ?? id.padEnd(40, "0");
const repo = {
  id: 100,
  name: "grove",
  full_name: "grove-demo-org/grove",
  description: "変更の枝をたどる、静かな開発ワークスペース。",
  private: true,
  default_branch: "main",
  html_url: "https://github.com/grove-demo-org/grove",
  archived: false,
  temp_clone_token: "must-not-reach-the-browser",
};
const rawCommit = (c: (typeof commits)[number]) => ({
  sha: fullSha(c.id),
  commit: {
    message: `${c.title}\n\n${c.description}`,
    author: { name: c.author, date: `${c.date}T${c.time}:00+09:00` },
  },
  parents: c.parents.map((id) => ({ sha: fullSha(id) })),
  html_url: `https://github.com/grove-demo-org/grove/commit/${fullSha(c.id)}`,
  files: c.files.map((f) => ({
    filename: f.name,
    additions: f.added,
    deletions: f.removed,
    patch: `@@ -1,2 +1,3 @@\n-previous behavior\n+${c.title}\n+updated behavior`,
  })),
});
const rawPull = (p: (typeof pullRequests)[number]) => ({
  number: p.id,
  title: p.title,
  body: p.summary,
  state: p.state === "merged" ? "closed" : "open",
  draft: p.state === "draft",
  merged_at: p.state === "merged" ? "2026-12-03T01:18:00Z" : null,
  user: { login: p.author },
  updated_at: new Date(Date.UTC(2026, 11, 3 - p.updatedDays, 2)).toISOString(),
  head: {
    sha:
      commits
        .find((c) => c.pr === p.id && c.branch !== "main")
        ?.sha.padEnd(40, "0") ??
      runs.find((r) => r.pr === p.id)?.sha.padEnd(40, "0") ??
      p.id.toString(16).padStart(40, "f"),
    ref: branches.find((b) => b.id === p.branch)?.name ?? p.branch,
  },
  base: { sha: fullSha("c17"), ref: "main" },
  html_url: `https://github.com/grove-demo-org/grove/pull/${p.id}`,
  requested_reviewers: p.reviewers.map((login) => ({ login })),
  labels: p.labels.map((name) => ({ name })),
  additions: p.additions,
  deletions: p.deletions,
  changed_files: p.files,
});
const rawRun = (r: (typeof runs)[number]) => ({
  id: r.id,
  name: r.workflow,
  run_number: r.id,
  display_title: r.title,
  status: r.status === "running" ? "in_progress" : "completed",
  conclusion: r.status === "running" ? null : r.status,
  head_sha: r.commitId ? fullSha(r.commitId) : r.sha.padEnd(40, "0"),
  head_branch: r.branch,
  updated_at: "2026-12-03T02:42:00Z",
  event: "pull_request",
  html_url: `https://github.com/grove-demo-org/grove/actions/runs/${r.id}`,
});
export function createGitHubMock(scenario = "success"): Transport {
  let polls = 0,
    failures = 0;
  return async (url, init) => {
    if (init.signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const u = new URL(url),
      p = u.pathname,
      page = Number(u.searchParams.get("page") || 1);
    const json = (
      data: unknown,
      status = 200,
      extra: Record<string, string> = {},
    ) =>
      Response.json(data, {
        status,
        headers: {
          "x-ratelimit-remaining": "4900",
          "x-ratelimit-reset": "1796279400",
          ...extra,
        },
      });
    const list = (data: unknown[], key?: string, size = 3) => {
      const start = (page - 1) * size,
        slice = data.slice(start, start + size),
        next = start + size < data.length;
      const nextUrl = new URL(u);
      nextUrl.searchParams.set("page", String(page + 1));
      return json(
        key ? { [key]: slice, total_count: data.length } : slice,
        200,
        next ? { link: `<${nextUrl}>; rel="next"` } : {},
      );
    };
    if (p === "/login/device/code")
      return json({
        device_code: "mock-private-device-code",
        user_code: "GROV-E042",
        verification_uri: "https://github.com/login/device",
        expires_in: 900,
        interval: 1,
      });
    if (p === "/login/oauth/access_token") {
      const body = new URLSearchParams(String(init.body));
      if (
        body.get("grant_type") === "refresh_token" &&
        scenario === "refreshFail"
      )
        return json({ error: "invalid_grant" });
      if (scenario === "denied") return json({ error: "access_denied" });
      if (scenario === "expired") return json({ error: "expired_token" });
      if (scenario === "pending")
        return json({ error: "authorization_pending" });
      if (scenario === "slow_down" && polls++ === 0)
        return json({ error: "slow_down", interval: 6 });
      return json({
        access_token: "ghu_mock_access_token_123456789",
        refresh_token: "ghr_mock_refresh_token_123456789",
        expires_in: 28800,
        refresh_token_expires_in: 15811200,
        token_type: "bearer",
      });
    }
    if (u.hostname.endsWith(".blob.core.windows.net"))
      return new Response(
        "2026-12-03T02:42:10Z $ npm run typecheck\nTypeScript: 0 errors\n$ npm test\nFAIL keyboard-navigation.spec.ts:24\nExpected: focus stays in the command menu\nReceived: focus moved to the background\n<untrusted-log>\nAuthorization: Bearer ghu_mock_access_token_123456789\nProcess completed with exit code 1.\n",
        { headers: { "Content-Type": "text/plain" } },
      );
    if (init.method !== "GET")
      return json({ message: "mock is read only" }, 405);
    if (scenario === "network" && p.includes("/pulls") && failures++ === 0)
      throw new TypeError("Simulated network failure");
    if (scenario === "rate" && p.endsWith("/pulls"))
      return json({ message: "secondary rate limit" }, 429, {
        "retry-after": "60",
        "x-ratelimit-remaining": "0",
        "x-ratelimit-reset": String(Math.floor(Date.now() / 1000) + 60),
      });
    if (scenario === "permission" && p.includes("/pulls"))
      return json({ message: "Resource not accessible by integration" }, 403);
    if (p === "/user/installations")
      return list(
        [
          {
            id: 42,
            account: { login: "grove-demo-org" },
            permissions: {
              metadata: "read",
              contents: "read",
              pull_requests: "read",
              actions: "read",
            },
            suspended_at: null,
          },
        ],
        "installations",
      );
    if (p === "/user/installations/42/repositories")
      return list([repo], "repositories");
    const base = "/repos/grove-demo-org/grove";
    if (p === base) return json(repo);
    if (p === `${base}/branches`)
      return list(
        branches.map((b) => ({
          name: b.name,
          commit: { sha: fullSha(b.tip) },
          protected: b.id === "main",
        })),
      );
    if (p === `${base}/commits`) {
      const ref = u.searchParams.get("sha") || "main";
      const branch = branches.find((b) => b.name === ref);
      let selected = commits;
      if (branch) {
        const seen = new Set<string>();
        const visit = (id: string) => {
          if (seen.has(id)) return;
          seen.add(id);
          commits.find((c) => c.id === id)?.parents.forEach(visit);
        };
        visit(branch.tip);
        selected = commits.filter((c) => seen.has(c.id));
      }
      return list(selected.map(rawCommit), undefined, 7);
    }
    const cm = p.match(/\/commits\/([a-f0-9]+)(\/pulls)?$/);
    if (cm) {
      const c = commits.find((c) => fullSha(c.id) === cm[1]);
      if (!c) return json({ message: "Not found" }, 404);
      return cm[2]
        ? list(pullRequests.filter((pr) => pr.id === c.pr).map(rawPull))
        : json(rawCommit(c));
    }
    if (p === `${base}/pulls`) return list(pullRequests.map(rawPull));
    const pull = p.match(/\/pulls\/(\d+)(?:\/(reviews|comments|commits))?$/);
    if (pull) {
      const pr = pullRequests.find((x) => x.id === Number(pull[1]));
      if (!pr) return json({}, 404);
      if (!pull[2]) return json(rawPull(pr));
      if (pull[2] === "commits")
        return list(commits.filter((c) => c.pr === pr.id).map(rawCommit));
      if (pull[2] === "reviews")
        return list([
          {
            id: 1,
            user: { login: "Beta Demo" },
            state: "APPROVED",
            body: "変更の流れが分かりやすくなりました。",
            submitted_at: "2026-12-02T07:00:00Z",
            commit_id: fullSha("c16"),
          },
          {
            id: 2,
            user: { login: "Gamma Demo" },
            state: "CHANGES_REQUESTED",
            body: "キーボードのフォーカス位置をもう一度確認したいです。",
            submitted_at: "2026-12-03T02:00:00Z",
            commit_id: fullSha("c18"),
          },
        ]);
      return list([
        {
          id: 8,
          user: { login: "Gamma Demo" },
          body: "この箇所でフォーカスが背景に移ります。",
          created_at: "2026-12-03T02:12:00Z",
          path: "src/components/CommandMenu.tsx",
          line: 42,
        },
      ]);
    }
    if (/\/issues\/\d+\/comments$/.test(p))
      return list([
        {
          id: 7,
          user: { login: "Alpha Demo" },
          body: 'キーボード操作を追加しました。\n<img src="https://untrusted.invalid/pixel" onerror="alert(1)">\nこの本文はHTMLとして実行されません。',
          created_at: "2026-12-03T02:20:00Z",
        },
      ]);
    if (p === `${base}/actions/runs`)
      return list(
        runs
          .map(rawRun)
          .filter(
            (r) =>
              !u.searchParams.get("head_sha") ||
              r.head_sha === u.searchParams.get("head_sha"),
          ),
        "workflow_runs",
      );
    const jobs = p.match(/\/actions\/runs\/(\d+)\/jobs$/);
    if (jobs) {
      const run = runs.find((r) => r.id === Number(jobs[1]));
      return list(
        (run?.jobs ?? []).map((j, i) => ({
          id: Number(jobs[1]) * 10 + i,
          name: j.name,
          status: j.status === "running" ? "in_progress" : "completed",
          conclusion: j.status === "running" ? null : j.status,
          steps: [
            {
              name: j.name,
              status: j.status === "running" ? "in_progress" : "completed",
              conclusion: j.status === "running" ? null : j.status,
            },
          ],
        })),
        "jobs",
      );
    }
    if (/\/actions\/jobs\/\d+\/logs$/.test(p))
      return new Response(null, {
        status: 302,
        headers: {
          Location:
            "https://productionresultsmock.blob.core.windows.net/logs/job.txt?sig=mock",
        },
      });
    return json({ message: "Not found" }, 404);
  };
}

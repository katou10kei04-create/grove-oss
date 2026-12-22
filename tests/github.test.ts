import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { GitHubService } from "../server/github.ts";
import type { Transport } from "../server/github.ts";
import { createGitHubMock } from "../server/github-mock.ts";
import { githubMiddleware, assertLoopbackHost } from "../server/github-api.ts";
import { reviewSummary, githubGraph, localMatch, prReviewEvidence, prEvidenceState } from "../src/github-model.ts";
import type { GitHubRepo, GitHubCommit } from "../src/github-types.ts";
import type { GitHubPR, GitHubResult, GitHubRun } from "../src/github-types.ts";

const evidenceNow = Date.parse("2026-12-16T07:00:10Z");
const evidenceRepo = "grove-demo-org/grove";
const evidenceSha = "0123456789abcdef0123456789abcdef01234567";
function evidenceFixture(): GitHubResult<GitHubPR> {
  return { source:"live", fetchedAt:evidenceNow-1000, ttlMs:60_000, cached:false, stale:false, nextPage:null,
    data:{ number:41, title:"PRIVATE_TITLE", body:"PRIVATE_BODY", state:"open", draft:false, merged:false,
      author:"PRIVATE_AUTHOR", updatedAt:"2026-12-15T09:00:00Z", headSha:evidenceSha, baseSha:"PRIVATE_BASE",
      headRef:"PRIVATE_HEAD_REF", baseRef:"PRIVATE_BASE_REF", url:`https://github.com/${evidenceRepo}/pull/41`,
      reviewers:["PRIVATE_REVIEWER"],labels:["PRIVATE_LABEL"] } };
}

test("PR evidence copies exactly six selected metadata fields and original retrieval time", () => {
  const r=evidenceFixture();r.cached=true;
  const ev=prReviewEvidence(evidenceRepo,41,r,false,null,evidenceNow);
  assert.equal(ev.available,true);
  assert.equal(ev.text,[`リポジトリ: ${evidenceRepo}`,"PR: #41",`URL: ${r.data.url}`,`Head SHA: ${evidenceSha}`,
    "状態: Open","取得日時 (UTC): 2026-12-16T07:00:09.000Z"].join("\n"));
  assert.equal(ev.expiresAt,r.fetchedAt+60_000);
  assert.ok(!ev.text.includes("PRIVATE_"));
});

test("PR evidence uses explicit Draft, Merged, Closed and Open status", () => {
  for (const [state,draft,merged,label] of [
    ["open",true,false,"Draft"],["closed",false,true,"Merged"],["closed",false,false,"Closed"],["closed",true,false,"Closed"],["open",false,false,"Open"],
  ] as const) {
    const r=evidenceFixture();Object.assign(r.data,{state,draft,merged});
    const ev=prReviewEvidence(evidenceRepo,41,r,false,null,evidenceNow);
    assert.ok(ev.available);
    assert.equal(prEvidenceState(r.data),label);
    assert.ok(ev.text.includes(`状態: ${label}\n`));
  }
});

test("PR evidence accepts only complete SHA-1 or SHA-256 hex lengths", () => {
  for (const length of [0, 39, 40, 41, 63, 64, 65]) {
    const r=evidenceFixture();r.data.headSha="a".repeat(length);
    const ev=prReviewEvidence(evidenceRepo,41,r,false,null,evidenceNow);
    assert.equal(ev.available,length===40 || length===64,`SHA length ${length}`);
    if (ev.available) assert.ok(ev.text.includes(`Head SHA: ${r.data.headSha}\n`));
  }
  const r=evidenceFixture();r.data.headSha="z".repeat(64);
  assert.equal(prReviewEvidence(evidenceRepo,41,r,false,null,evidenceNow).available,false);
});

test("PR evidence refuses mock, pending, absent, cached error and stale results", () => {
  const fault={code:"OFFLINE",message:"synthetic"};
  const valid=evidenceFixture();
  assert.equal(prReviewEvidence(evidenceRepo,41,null,false,null,evidenceNow).available,false);
  assert.equal(prReviewEvidence(evidenceRepo,41,valid,true,null,evidenceNow).available,false);
  assert.equal(prReviewEvidence(evidenceRepo,41,valid,false,fault,evidenceNow).available,false);
  for (const changes of [{source:"mock" as const},{stale:true},{error:fault},{fetchedAt:evidenceNow-60_000},
    {ttlMs:0},{fetchedAt:evidenceNow+1000},{fetchedAt:Number.NaN}]) {
    const r={...valid,...changes};
    assert.equal(prReviewEvidence(evidenceRepo,41,r,false,null,evidenceNow).available,false,JSON.stringify(changes));
  }
});

test("PR evidence refuses mismatched selection, truncated SHA, unsafe URL and unexpected state", () => {
  const valid=evidenceFixture();
  assert.equal(prReviewEvidence("grove-demo-org/other",41,valid,false,null,evidenceNow).available,false);
  assert.equal(prReviewEvidence(evidenceRepo,42,valid,false,null,evidenceNow).available,false);
  assert.equal(prReviewEvidence("grove-demo-org/grove\nsecret",41,valid,false,null,evidenceNow).available,false);
  for (const changes of [{headSha:evidenceSha.slice(0,12)}, {url:valid.data.url+"?secret=bad"},
    {url:"https://elsewhere.invalid/grove-demo-org/grove/pull/41"},{url:valid.data.url+"/"},
    {url:"https://github.com/grove-demo-org/grove/pull/42"},{state:"unknown"},{number:42},{merged:true}]) {
    const r={...valid,data:{...valid.data,...changes}};
    assert.equal(prReviewEvidence(evidenceRepo,41,r,false,null,evidenceNow).available,false,JSON.stringify(changes));
  }
});

test("live test configuration confines reads to the approved App and repository before transport", async () => {
  let time = Date.now();
  let wrongApp = true;
  let writes = false;
  let calls = 0;
  const base = createGitHubMock();
  const service = new GitHubService({
    liveEnabled: true, clientId: "test-public-client", expectedAppId: 900000001,
    allowedRepository: "grove-demo-org/grove", now: () => time,
    fetcher: async (url, init) => {
      calls++;
      const response = await base(url, init);
      if (new URL(url).pathname === "/user/installations") {
        const value = await response.json();
        for (const i of value.installations) {
          i.app_id = wrongApp ? 900000002 : 900000001; i.repository_selection = "selected";
          if (writes) i.permissions.contents = "write";
        }
        return Response.json(value);
      }
      if (new URL(url).pathname === "/user/installations/42/repositories") {
        const value = await response.json();
        value.repositories.push({...value.repositories[0], id: 101, full_name:"grove-demo-org/outside"});
        return Response.json(value);
      }
      return response;
    },
  });
  try {
    await service.start("live"); time += 5000; await service.poll();
    const excluded = await service.read("installations", {});
    assert.deepEqual(excluded.data, []);
    await assert.rejects(() => service.read("repositories", {installationId:42}), code("INSTALLATION"));
    wrongApp = false;
    await service.read("installations", {refresh:true});
    const repos = await service.read("repositories", {installationId:42});
    assert.equal((repos.data as GitHubRepo[]).length, 1);
    await service.read("open", {repository:"grove-demo-org/grove"});
    const before = calls;
    await assert.rejects(() => service.read("open", {repository:"grove-demo-org/outside"}), code("REPOSITORY_SCOPE"));
    await assert.rejects(() => service.read("commits", {repository:"grove-demo-org/outside"}), code("REPOSITORY_SCOPE"));
    assert.equal(calls, before);
    writes = true;
    await assert.rejects(() => service.read("installations", {refresh:true}), code("APP_PERMISSIONS"));
    assert.equal(service.status().phase, "error");
    assert.equal(service.diagnostics().authenticated, false);
  } finally { service.dispose(); }
});

test("safe diagnostics measure cache and traffic and show credentials/cache discarded after disconnect", async () => {
  const s = setup();
  try {
    await open(s);
    await s.service.read("installations", {});
    const before = s.service.diagnostics();
    assert.ok(before.authenticated && before.refreshAvailable && before.cachedEntries);
    assert.ok(before.requests > 0 && before.authRequests === 2 && before.cacheHits > 0);
    assert.ok(before.receivedBodyBytes > 0);
    assert.ok(!/ghu_|ghr_|mock-private|access_token|refresh_token/.test(JSON.stringify(before)));
    s.service.disconnect();
    const after = s.service.diagnostics();
    assert.equal(after.authenticated, false);
    assert.equal(after.refreshAvailable, false);
    assert.equal(after.pendingDevice, false);
    assert.equal(after.cachedEntries, 0);
    assert.equal(after.cacheBytes, 0);
    const n = s.calls.length;
    await assert.rejects(() => s.service.read("installations", {}), code("AUTH_REQUIRED"));
    assert.equal(s.calls.length, n);
  } finally { s.service.dispose(); }
});

test("mock PR heads resolve to commits and Actions matching is exact, not a branch-name guess", async () => {
  const s = setup();
  try {
    await open(s);
    const p42 = (await s.service.read("pull", { number: 42 })).data as GitHubPR;
    const p37 = (await s.service.read("pull", { number: 37 })).data as GitHubPR;
    assert.notEqual(p42.headSha, p37.headSha);
    const matched = (await s.service.read("runs", { sha: p42.headSha }))
      .data as GitHubRun[];
    assert.ok(matched.every((r) => r.headSha === p42.headSha));
    assert.ok(!matched.some((r) => r.id === 119));
    const failed = (await s.service.read("runs", { sha: p37.headSha }))
      .data as GitHubRun[];
    assert.ok(failed.some((r) => r.id === 119));
    assert.ok((await s.service.read("commit", { sha: p37.headSha })).data);
  } finally {
    s.service.dispose();
  }
});

test("oversized bodies stop reading and an expired signed log URL does not invalidate GitHub auth", async () => {
  let cancelled = false;
  const huge = setup(
    "success",
    (base) => async (url, init) =>
      url.endsWith("/branches?per_page=30&page=1")
        ? new Response(
            new ReadableStream<Uint8Array>({
              start(c) {
                c.enqueue(new Uint8Array(2_000_001));
              },
              cancel() {
                cancelled = true;
              },
            }),
          )
        : base(url, init),
  );
  try {
    await open(huge);
    await assert.rejects(
      () => huge.service.read("branches", {}),
      code("TOO_LARGE"),
    );
    assert.equal(cancelled, true);
  } finally {
    huge.service.dispose();
  }
  const expired = setup(
    "success",
    (base) => async (url, init) =>
      new URL(url).hostname.endsWith(".blob.core.windows.net")
        ? new Response("", { status: 403 })
        : base(url, init),
  );
  try {
    await open(expired);
    await assert.rejects(
      () => expired.service.read("log", { jobId: 1 }),
      code("LOG_DOWNLOAD"),
    );
    assert.equal(expired.service.status().phase, "connected");
  } finally {
    expired.service.dispose();
  }
});

test("network timeout stops authentication without leaking the upstream error", async () => {
  const keep = setTimeout(() => {}, 1000);
  const service = new GitHubService({
    timeoutMs: 10,
    mockFactory: () => async (_url, init) =>
      new Promise<Response>((_, reject) =>
        init.signal?.addEventListener(
          "abort",
          () => reject(new Error("sensitive upstream failure")),
          { once: true },
        ),
      ),
  });
  try {
    await assert.rejects(() => service.start("mock"), code("TIMEOUT"));
    assert.equal(service.status().phase, "error");
    assert.ok(!JSON.stringify(service.status()).includes("sensitive"));
  } finally {
    clearTimeout(keep);
    service.dispose();
  }
});

test("concurrent reads are bounded and malformed metadata is an explicit failure", async () => {
  let hold = false;
  const release: (() => void)[] = [];
  const s = setup(
    "success",
    (base) => async (url, init) =>
      hold
        ? new Promise<Response>((resolve, reject) =>
            release.push(() => void base(url, init).then(resolve, reject)),
          )
        : base(url, init),
  );
  try {
    await open(s);
    hold = true;
    const pending = ["branches", "pulls", "commits", "runs"].map((resource) =>
      s.service.read(resource, {}),
    );
    await new Promise((r) => setTimeout(r, 0));
    await assert.rejects(
      () => s.service.read("commit", { sha: "a".repeat(40) }),
      code("LOCAL_RATE"),
    );
    release.forEach((done) => done());
    await Promise.all(pending);
  } finally {
    s.service.dispose();
  }
  const broken = setup(
    "success",
    (base) => async (url, init) =>
      new URL(url).pathname === "/repos/grove-demo-org/grove"
        ? Response.json({})
        : base(url, init),
  );
  try {
    await connect(broken);
    await broken.service.read("installations", {});
    await broken.service.read("repositories", { installationId: 42 });
    await assert.rejects(
      () => broken.service.read("open", { repository: "grove-demo-org/grove" }),
      code("BAD_RESPONSE"),
    );
  } finally {
    broken.service.dispose();
  }
});

function setup(scenario = "success", wrap?: (base: Transport) => Transport) {
  let time = Date.UTC(2026, 11, 3, 3);
  const calls: { url: string; init: RequestInit }[] = [];
  const base = createGitHubMock(scenario);
  const transport = wrap ? wrap(base) : base;
  const service = new GitHubService({
    now: () => time,
    mockFactory: () => async (url, init) => {
      calls.push({ url, init });
      return transport(url, init);
    },
  });
  return {
    service,
    calls,
    advance: (ms: number) => (time += ms),
    now: () => time,
  };
}
async function connect(s: ReturnType<typeof setup>) {
  await s.service.start("mock");
  s.advance(1000);
  assert.equal((await s.service.poll()).phase, "connected");
}
async function open(s: ReturnType<typeof setup>) {
  await connect(s);
  await s.service.read("installations", {});
  const repos = await s.service.read("repositories", { installationId: 42 });
  const repo = (repos.data as GitHubRepo[])[0];
  await s.service.read("open", { repository: repo.fullName });
  return repo;
}
const code = (expected: string) => (error: unknown) =>
  !!error &&
  typeof error === "object" &&
  "code" in error &&
  error.code === expected;

type PollReply = "success" | "access_denied" | "expired_token" | "network";
function heldPolls() {
  const polls: { complete: (reply: PollReply) => Promise<void> }[] = [];
  const s = setup("success", (base) => (url, init) => {
    if (
      new URL(url).pathname === "/login/oauth/access_token" &&
      new URLSearchParams(String(init.body)).get("grant_type") ===
        "urn:ietf:params:oauth:grant-type:device_code"
    ) {
      // Ignore abort deliberately so late provider responses exercise the guards.
      return new Promise<Response>((resolve, reject) => {
        polls.push({
          complete: async (reply) => {
            if (reply === "network") reject(new Error("mock transport failure"));
            else resolve(
              reply === "success"
                ? await base(url, { ...init, signal: undefined })
                : Response.json({ error: reply }),
            );
          },
        });
      });
    }
    return base(url, init);
  });
  return { ...s, polls };
}

test("overlapping Device Flow polls cannot replace success with a late failure", async () => {
  for (const failure of ["access_denied", "expired_token", "network"] as const) {
    const s = heldPolls();
    const tasks: Promise<unknown>[] = [];
    try {
      await s.service.start("mock");
      s.advance(5000);
      const first = s.service.poll();
      tasks.push(first);
      s.advance(5000);
      const second = s.service.poll();
      tasks.push(second);
      await s.polls[0].complete("success");
      assert.equal((await first).phase, "connected");
      if (s.polls[1]) await s.polls[1].complete(failure);
      await second;
      assert.equal(s.service.status().phase, "connected", failure);
      assert.equal(s.polls.length, 1, "two tabs must send only one poll");
      assert.ok(s.service.diagnostics().authenticated);
      await s.service.read("installations", {});
    } finally {
      await Promise.all(s.polls.map((poll) => poll.complete("network")));
      await Promise.allSettled(tasks);
      s.service.dispose();
    }
  }
});

test("late Device Flow replies cannot revive a disconnected or expired session", async () => {
  for (const end of ["disconnect", "expiry"] as const) {
    for (const reply of ["success", "network"] as const) {
      const s = heldPolls();
      const tasks: Promise<unknown>[] = [];
      try {
        await s.service.start("mock");
        s.advance(5000);
        const polling = s.service.poll();
        tasks.push(polling);
        if (end === "disconnect") s.service.disconnect();
        else s.advance(901000);
        await s.polls[0].complete(reply);
        await Promise.allSettled([polling]);
        assert.equal(
          s.service.status().phase,
          end === "disconnect" ? "disconnected" : "expired",
        );
        const after = s.service.diagnostics();
        assert.ok(
          !after.authenticated && !after.refreshAvailable && !after.pendingDevice,
        );
        assert.equal(after.cachedEntries, 0);
        const before = s.calls.length;
        await assert.rejects(
          () => s.service.read("installations", {}), code("AUTH_REQUIRED"),
        );
        assert.equal(s.calls.length, before);
      } finally {
        await Promise.all(s.polls.map((poll) => poll.complete("network")));
        await Promise.allSettled(tasks);
        s.service.dispose();
      }
    }
  }
});

test("an old poll cannot clear a new session's poll lock or authentication state", async () => {
  for (const reply of ["success", "access_denied", "network"] as const) {
    const s = heldPolls();
    const tasks: Promise<unknown>[] = [];
    try {
      await s.service.start("mock");
      s.advance(5000);
      const old = s.service.poll();
      tasks.push(old);
      s.service.disconnect();
      await s.service.start("mock");
      s.advance(5000);
      const current = s.service.poll();
      tasks.push(current);
      await s.polls[0].complete(reply);
      await Promise.allSettled([old]);
      assert.equal(s.service.status().phase, "pending");
      s.advance(5000);
      const otherTab = s.service.poll();
      tasks.push(otherTab);
      await s.polls[1].complete("success");
      await current;
      if (s.polls[2]) await s.polls[2].complete("expired_token");
      await otherTab;
      assert.equal(
        s.polls.length, 2, "a late old poll must not unlock the current poll",
      );
      assert.equal(s.service.status().phase, "connected");
      assert.ok(s.service.diagnostics().authenticated);
    } finally {
      await Promise.all(s.polls.map((poll) => poll.complete("network")));
      await Promise.allSettled(tasks);
      s.service.dispose();
    }
  }
});

test("terminal poll failures discard auth state and stop further authenticated reads", async () => {
  for (const [reply, phase] of [
    ["access_denied", "denied"],
    ["expired_token", "expired"],
    ["network", "error"],
  ] as const) {
    const s = heldPolls();
    try {
      await s.service.start("mock");
      s.advance(5000);
      const polling = s.service.poll();
      const settled = Promise.allSettled([polling]);
      await s.polls[0].complete(reply);
      await settled;
      assert.equal(s.service.status().phase, phase);
      const after = s.service.diagnostics();
      assert.ok(
        !after.authenticated && !after.refreshAvailable && !after.pendingDevice,
      );
      assert.equal(after.cachedEntries, 0);
      const before = s.calls.length;
      await assert.rejects(
        () => s.service.read("installations", {}), code("AUTH_REQUIRED"),
      );
      await s.service.poll();
      assert.equal(s.calls.length, before);
      s.advance(901000);
      assert.equal(
        s.service.status().phase, phase,
        "failed auth must remain stable after later reads and status checks",
      );
    } finally {
      s.service.dispose();
    }
  }
});

test("GitHub is silent at startup and live traffic requires explicit configuration", async () => {
  assert.doesNotThrow(() => assertLoopbackHost("127.0.0.1"));
  assert.throws(() => assertLoopbackHost("0.0.0.0"));
  assert.throws(() => assertLoopbackHost(true));
  let calls = 0;
  const service = new GitHubService({
    fetcher: async () => {
      calls++;
      throw new Error();
    },
  });
  try {
    assert.equal(service.status().phase, "disconnected");
    assert.equal(service.status().liveConfigured, false);
    await assert.rejects(() => service.start("live"), code("LIVE_DISABLED"));
    await assert.rejects(
      () => service.read("installations", {}),
      code("AUTH_REQUIRED"),
    );
    assert.equal(calls, 0);
  } finally {
    service.dispose();
  }
});
test("Device Flow obeys the provider interval, connects, and never exposes credentials", async () => {
  const s = setup();
  try {
    const auth = await s.service.start("mock");
    assert.equal(auth.code, "GROV-E042");
    const n = s.calls.length;
    await s.service.poll();
    assert.equal(s.calls.length, n);
    s.advance(1000);
    const status = await s.service.poll();
    assert.equal(status.phase, "connected");
    const output = JSON.stringify(status);
    assert.ok(!output.includes("access_token"));
    assert.ok(!output.includes("mock-private"));
    assert.ok(!output.includes("ghu_"));
    s.service.disconnect();
    assert.equal(s.service.status().phase, "disconnected");
    await assert.rejects(
      () => s.service.read("installations", {}),
      code("AUTH_REQUIRED"),
    );
  } finally {
    s.service.dispose();
  }
});
test("authorization denial, provider expiry and local expiry are distinct", async () => {
  for (const [scenario, phase] of [
    ["denied", "denied"],
    ["expired", "expired"],
  ] as const) {
    const s = setup(scenario);
    try {
      await s.service.start("mock");
      s.advance(1000);
      assert.equal((await s.service.poll()).phase, phase);
    } finally {
      s.service.dispose();
    }
  }
  const s = setup("pending");
  try {
    await s.service.start("mock");
    s.advance(901000);
    assert.equal((await s.service.poll()).phase, "expired");
    assert.equal(s.calls.length, 1);
  } finally {
    s.service.dispose();
  }
});
test("slow_down increases the interval and cancellation discards a late auth response", async () => {
  const s = setup("slow_down");
  try {
    await s.service.start("mock");
    s.advance(1000);
    const slow = await s.service.poll();
    assert.equal(slow.pollAfterMs, 6000);
    const n = s.calls.length;
    s.advance(1000);
    await s.service.poll();
    assert.equal(s.calls.length, n);
    s.advance(5000);
    assert.equal((await s.service.poll()).phase, "connected");
  } finally {
    s.service.dispose();
  }
  let resolve!: (r: Response) => void;
  const late = new GitHubService({
    mockFactory: () => async () => new Promise<Response>((r) => (resolve = r)),
  });
  const task = late.start("mock");
  late.disconnect();
  resolve(
    Response.json({
      device_code: "late-private",
      user_code: "LATE",
      expires_in: 900,
      interval: 1,
    }),
  );
  await assert.rejects(() => task, code("CANCELLED"));
  assert.equal(late.status().phase, "disconnected");
  late.dispose();
});
test("expiring Device Flow tokens refresh without a client secret and fail closed", async () => {
  const s = setup();
  try {
    await connect(s);
    s.advance(28800000 - 15000);
    await s.service.read("installations", {});
    const refresh = s.calls.find((c) =>
      String(c.init.body).includes("grant_type=refresh_token"),
    );
    assert.ok(refresh);
    assert.ok(!String(refresh.init.body).includes("client_secret"));
    assert.equal(s.service.status().phase, "connected");
    s.advance(28800001);
    assert.equal(s.service.status().phase, "expired");
    const expired = s.service.diagnostics();
    assert.ok(!expired.authenticated && !expired.refreshAvailable && !expired.pendingDevice);
    assert.equal(expired.cachedEntries, 0);
    await assert.rejects(
      () => s.service.read("installations", {}),
      code("AUTH_REQUIRED"),
    );
  } finally {
    s.service.dispose();
  }
  const f = setup("refreshFail");
  try {
    await connect(f);
    await f.service.read("installations", {});
    f.advance(28800000 - 15000);
    await assert.rejects(() => f.service.read("installations", {}));
    assert.equal(f.service.status().phase, "expired");
    const failed = f.service.diagnostics();
    assert.ok(!failed.authenticated && !failed.refreshAvailable && !failed.pendingDevice);
    assert.equal(failed.cachedEntries, 0);
  } finally {
    f.service.dispose();
  }
});
test("cache hits avoid traffic and a failed manual refresh explicitly returns stale data", async () => {
  let fail = false;
  const s = setup(
    "success",
    (base) => async (url, init) =>
      fail && new URL(url).pathname === "/user/installations"
        ? new Response("", { status: 503 })
        : base(url, init),
  );
  try {
    await connect(s);
    const first = await s.service.read("installations", {});
    const n = s.calls.length;
    assert.equal((await s.service.read("installations", {})).cached, true);
    assert.equal(s.calls.length, n);
    fail = true;
    const stale = await s.service.read("installations", { refresh: true });
    assert.equal(stale.stale, true);
    assert.equal(stale.error?.code, "UPSTREAM");
    assert.equal(stale.fetchedAt, first.fetchedAt);
    assert.deepEqual(stale.data, first.data);
    const stillStale = await s.service.read("installations", {});
    assert.equal(stillStale.stale, true);
    assert.equal(stillStale.error?.code, "UPSTREAM");
    s.service.disconnect();
    await assert.rejects(
      () => s.service.read("installations", {}),
      code("AUTH_REQUIRED"),
    );
  } finally {
    s.service.dispose();
  }
});
test("concurrent cache fills retain the newest request and count only stored bytes", async () => {
  const replies: ((response: Response) => void)[] = [];
  const s = setup("success", (base) => (url, init) =>
    new URL(url).pathname.endsWith("/branches")
      ? new Promise<Response>((resolve) => replies.push(resolve))
      : base(url, init),
  );
  try {
    await open(s);
    const before = s.service.diagnostics();
    const reads = Array.from({ length: 4 }, () => s.service.read("branches", {}));
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(replies.length, 4);
    for (let i = 3; i >= 0; i--) {
      replies[i](Response.json([{ name: `reply-${i}`, commit: { sha: "a".repeat(40) }, protected: false }]));
      await reads[i];
    }
    const cached = await s.service.read("branches", {});
    assert.equal((cached.data as { name: string }[])[0].name, "reply-3");
    assert.equal(cached.cached, true);
    const after = s.service.diagnostics();
    assert.equal(after.cachedEntries - before.cachedEntries, 1);
    assert.equal(after.cacheBytes - before.cacheBytes, Buffer.byteLength(JSON.stringify(cached.data)));
  } finally { s.service.dispose(); }
});

test("a late failed refresh cannot mark a newer successful cache entry stale", async () => {
  let hold = false;
  const replies: ((response: Response) => void)[] = [];
  const s = setup("success", (base) => (url, init) =>
    hold && new URL(url).pathname.endsWith("/branches")
      ? new Promise<Response>((resolve) => replies.push(resolve))
      : base(url, init),
  );
  try {
    await open(s);
    await s.service.read("branches", {});
    hold = true;
    const old = s.service.read("branches", { refresh: true });
    const fresh = s.service.read("branches", { refresh: true });
    await new Promise((r) => setTimeout(r, 0));
    replies[1](Response.json([{ name: "fresh", commit: { sha: "b".repeat(40) }, protected: false }]));
    await fresh;
    replies[0](new Response("", { status: 503 }));
    await assert.rejects(old, code("CANCELLED"));
    const cached = await s.service.read("branches", {});
    assert.equal((cached.data as { name: string }[])[0].name, "fresh");
    assert.equal(cached.stale, false);
    assert.equal(cached.error, undefined);
  } finally { s.service.dispose(); }
});

test("cache replacement after eviction preserves the entry bound, byte count and TTL", async () => {
  let hold = false, release: ((response: Response) => void) | undefined;
  const s = setup("success", (base) => (url, init) =>
    hold && new URL(url).pathname.endsWith("/branches")
      ? new Promise<Response>((resolve) => { release = resolve; })
      : base(url, init),
  );
  try {
    await open(s);
    await s.service.read("branches", {});
    hold = true;
    const pending = s.service.read("branches", { refresh: true });
    await new Promise((r) => setTimeout(r, 0));
    // Empty mock pages have two-byte normalized bodies; they evict the old entry.
    for (let page = 3; page <= 66; page++) {
      s.advance(1100);
      await s.service.read("commits", { page });
    }
    assert.equal(s.service.diagnostics().cachedEntries, 64);
    assert.equal(s.service.diagnostics().cacheBytes, 128);
    release!(Response.json([{ name: "replacement", commit: { sha: "c".repeat(40) }, protected: false }]));
    const value = await pending;
    assert.equal(s.service.diagnostics().cachedEntries, 64);
    assert.equal(s.service.diagnostics().cacheBytes, 126 + Buffer.byteLength(JSON.stringify(value.data)));
    const calls = s.calls.length;
    await s.service.read("branches", {});
    assert.equal(s.calls.length, calls);
    hold = false;
    s.advance(60_000);
    assert.equal((await s.service.read("branches", {})).cached, false);
    assert.equal(s.calls.length, calls + 1);
  } finally { s.service.dispose(); }
});

test("cancelling one cache reader does not cancel another reader or populate obsolete data", async () => {
  const replies: (() => void)[] = [];
  const s = setup("success", (base) => (url, init) =>
    new URL(url).pathname.endsWith("/branches")
      ? new Promise<Response>((resolve, reject) => replies.push(() => void base(url, init).then(resolve, reject)))
      : base(url, init),
  );
  try {
    await open(s);
    const controller = new AbortController();
    const cancelled = s.service.read("branches", {}, controller.signal);
    const other = s.service.read("branches", {});
    await new Promise((r) => setTimeout(r, 0));
    controller.abort();
    replies[0]();
    await assert.rejects(cancelled, code("CANCELLED"));
    const before = s.service.diagnostics();
    replies[1]();
    const value = await other;
    assert.equal(s.service.diagnostics().cacheBytes - before.cacheBytes, Buffer.byteLength(JSON.stringify(value.data)));
    assert.equal((await s.service.read("branches", {})).cached, true);
  } finally { s.service.dispose(); }
});

test("large cache pages remain within eight megabytes with exact eviction accounting", async () => {
  const s = setup("success", (base) => (url, init) =>
    new URL(url).pathname.endsWith("/commits")
      ? Promise.resolve(Response.json([{
          sha: "a".repeat(40), parents: [],
          commit: { message: "Title\n" + "x".repeat(1_500_000), author: { name: "A", date: "2026-12-04T00:00:00Z" } },
        }]))
      : base(url, init),
  );
  try {
    await open(s);
    const sizes: number[] = [];
    for (const [resource, input] of [
      ["installations", {}], ["repositories", { installationId: 42 }], ["open", { repository: "grove-demo-org/grove" }],
    ] as const) sizes.push(Buffer.byteLength(JSON.stringify((await s.service.read(resource, input)).data)));
    for (let page = 1; page <= 7; page++) {
      const value = await s.service.read("commits", { page });
      const bytes = Buffer.byteLength(JSON.stringify(value.data));
      while (sizes.reduce((sum, n) => sum + n, 0) + bytes > 8_000_000) sizes.shift();
      sizes.push(bytes);
      const d = s.service.diagnostics();
      assert.equal(d.cachedEntries, sizes.length);
      assert.equal(d.cacheBytes, sizes.reduce((sum, n) => sum + n, 0));
      assert.ok(d.cacheBytes <= 8_000_000);
    }
    s.service.disconnect();
    assert.equal(s.service.diagnostics().cacheBytes, 0);
  } finally { s.service.dispose(); }
});

test("disconnect in another tab returns AUTH_REQUIRED before repository selection checks", async () => {
  const s = setup();
  await open(s);
  const server = createServer((req, res) => void githubMiddleware(s.service)(req, res, () => res.end()));
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const request = async (route: string, input: object) => fetch(`http://127.0.0.1:${address.port}/api/github/${route}`, {
    method: "POST", headers: { "Content-Type": "application/json", "X-Grove-Request": "1" }, body: JSON.stringify(input),
  });
  try {
    await request("disconnect", {});
    const before = s.calls.length;
    for (const [route, input] of [
      ["open", { repository: "grove-demo-org/grove" }],
      ["branches", { repository: "grove-demo-org/grove" }],
      ["repositories", { installationId: 42 }],
    ] as const) {
      const response = await request(route, input);
      assert.equal(response.status, 401);
      assert.equal((await response.json()).error.code, "AUTH_REQUIRED");
    }
    assert.equal(s.calls.length, before);
    await open(s);
    assert.ok((await s.service.read("branches", {})).data);
  } finally {
    s.service.dispose(); server.close(); server.closeAllConnections(); await once(server, "close");
  }
});

test("repo selection is installation-scoped and PR pagination retains distinct pages", async () => {
  const s = setup();
  try {
    await connect(s);
    await assert.rejects(
      () => s.service.read("open", { repository: "other/private" }),
      code("REPOSITORY"),
    );
    await s.service.read("installations", {});
    await assert.rejects(
      () => s.service.read("repositories", { installationId: 999 }),
      code("INSTALLATION"),
    );
    await s.service.read("repositories", { installationId: 42 });
    const repo = await s.service.read("open", {
      repository: "grove-demo-org/grove",
    });
    assert.ok(!JSON.stringify(repo).includes("temp_clone_token"));
    const first = await s.service.read("pulls", {}),
      second = await s.service.read("pulls", { page: first.nextPage });
    assert.equal(first.nextPage, 2);
    assert.notDeepEqual(first.data, second.data);
    assert.equal((await s.service.read("branches", {})).nextPage, 2);
  } finally {
    s.service.dispose();
  }
});
test("rate limits stop new traffic, while permission errors are never shown as success", async () => {
  const s = setup("rate");
  try {
    await open(s);
    await assert.rejects(() => s.service.read("pulls", {}), code("API_RATE"));
    const n = s.calls.length;
    await assert.rejects(
      () => s.service.read("branches", {}),
      code("API_RATE"),
    );
    assert.equal(s.calls.length, n);
    assert.ok(s.service.status().retryAt! > s.now());
  } finally {
    s.service.dispose();
  }
  const p = setup("permission");
  try {
    await open(p);
    await assert.rejects(() => p.service.read("pulls", {}), code("PERMISSION"));
  } finally {
    p.service.dispose();
  }
});
test("job logs follow only the allowed signed host, never forward auth, and redact secrets", async () => {
  const s = setup();
  try {
    await open(s);
    const jobs = await s.service.read("jobs", { runId: 119 });
    assert.ok(Array.isArray(jobs.data));
    const log = await s.service.read("log", { jobId: 1192 });
    const text = JSON.stringify(log);
    assert.ok(text.includes("FAIL"));
    assert.ok(!text.includes("ghu_mock"));
    const download = s.calls.find((c) =>
      new URL(c.url).hostname.endsWith(".blob.core.windows.net"),
    );
    assert.ok(download);
    assert.equal(
      new Headers(download.init.headers).has("Authorization"),
      false,
    );
    assert.ok(!text.includes("sig=mock"));
  } finally {
    s.service.dispose();
  }
  const bad = setup(
    "success",
    (base) => async (url, init) =>
      url.includes("/logs")
        ? new Response(null, {
            status: 302,
            headers: { Location: "http://127.0.0.1:9999/private" },
          })
        : base(url, init),
  );
  try {
    await open(bad);
    await assert.rejects(
      () => bad.service.read("log", { jobId: 1 }),
      code("DESTINATION"),
    );
    assert.ok(bad.calls.every((c) => !c.url.includes("9999")));
  } finally {
    bad.service.dispose();
  }
});
test("401 clears credentials/cache and cancelled requests do not populate the cache", async () => {
  let rejectAuth = false,
    wait = false;
  const s = setup("success", (base) => async (url, init) => {
    if (rejectAuth && url.includes("/branches"))
      return new Response("", { status: 401 });
    if (wait && url.includes("/pulls"))
      return new Promise<Response>((_, reject) =>
        init.signal?.addEventListener(
          "abort",
          () => reject(new Error("cancelled")),
          { once: true },
        ),
      );
    return base(url, init);
  });
  try {
    await open(s);
    wait = true;
    const abort = new AbortController();
    const request = s.service.read("pulls", {}, abort.signal);
    await new Promise((r) => setTimeout(r, 0));
    abort.abort();
    await assert.rejects(() => request, code("CANCELLED"));
    wait = false;
    rejectAuth = true;
    await assert.rejects(
      () => s.service.read("branches", {}),
      code("AUTH_REQUIRED"),
    );
    assert.equal(s.service.status().phase, "expired");
    assert.ok(!JSON.stringify(s.service.status()).includes("ghr_"));
  } finally {
    s.service.dispose();
  }
});
test("malformed responses and untrusted pagination URLs fail explicitly", async () => {
  const s = setup(
    "success",
    (base) => async (url, init) =>
      url.includes("/pulls")
        ? Response.json([], {
            headers: {
              Link: '<https://evil.invalid/steal?page=2>; rel="next"',
            },
          })
        : base(url, init),
  );
  try {
    await open(s);
    await assert.rejects(() => s.service.read("pulls", {}), code("PAGINATION"));
  } finally {
    s.service.dispose();
  }
});
test("review summaries preserve decisive reviews and local links require an exact SHA", () => {
  const reviews = [
    {
      id: 1,
      author: "a",
      state: "APPROVED",
      body: "",
      submittedAt: "2026-12-01",
      commitSha: "old",
    },
    {
      id: 2,
      author: "a",
      state: "COMMENTED",
      body: "",
      submittedAt: "2026-12-02",
      commitSha: "new",
    },
    {
      id: 3,
      author: "b",
      state: "CHANGES_REQUESTED",
      body: "",
      submittedAt: "2026-12-02",
      commitSha: "new",
    },
  ];
  assert.deepEqual(reviewSummary(reviews, "new"), {
    approved: 1,
    changes: 1,
    atHead: 0,
  });
  const graph = githubGraph(
    [
      {
        sha: "a".repeat(40),
        title: "change",
        message: "change",
        author: "A",
        date: "2026-12-03T00:00:00Z",
        parents: [],
        url: "",
      },
    ],
    [],
  );
  assert.ok(localMatch("a".repeat(40), graph.commits));
  assert.equal(localMatch("a".repeat(8), graph.commits), undefined);
});
function graphCommit(id: number, parents: number[] = []): GitHubCommit {
  return {
    sha: id.toString(16).padStart(40, "0"), parents: parents.map((p) => p.toString(16).padStart(40, "0")),
    title: `Commit ${id}`, message: `Commit ${id}\nBody`, author: "A", date: "2026-12-04T15:00:00Z", url: "",
  };
}

// Frozen ordering oracle from the previous implementation; the new queue must
// retain its round/source order, including missing parents and cyclic fallback.
function referenceOrder(source: GitHubCommit[]) {
  const remaining = new Map(source.map((c) => [c.sha, c]));
  const ordered: GitHubCommit[] = [];
  while (remaining.size) {
    const parents = new Set([...remaining.values()].flatMap((c) => c.parents).filter((id) => remaining.has(id)));
    const ready = [...remaining.values()].filter((c) => !parents.has(c.sha));
    if (!ready.length) { ordered.push(...remaining.values()); break; }
    for (const c of ready) { ordered.push(c); remaining.delete(c.sha); }
  }
  return ordered;
}

test("GitHub graph preserves ready-round order, lanes, branch colors and JST midnight", () => {
  const source = [graphCommit(1), graphCommit(2), graphCommit(3, [2]), graphCommit(4, [1])];
  source[1].date = "2026-12-04T14:59:00Z";
  const before = structuredClone(source);
  const graph = githubGraph(source, [
    { name: "main", sha: source[3].sha, protected: true },
    { name: "feature", sha: source[2].sha, protected: false },
  ]);
  assert.deepEqual(graph.commits.map((c) => [Number.parseInt(c.id, 16), c.lane, c.branch, c.date, c.time, c.parents]), [
    [3, 0, "refs/heads/feature", "2026-12-05", "00:00", source[2].parents],
    [4, 1, "refs/heads/main", "2026-12-05", "00:00", source[3].parents],
    [1, 1, "lane-1", "2026-12-05", "00:00", []],
    [2, 0, "lane-0", "2026-12-04", "23:59", []],
  ]);
  assert.deepEqual(graph.branches.map((b) => [b.name, b.tip, b.color, b.state]), [
    ["main", source[3].sha, "#7d70b4", "保護されたブランチ"],
    ["feature", source[2].sha, "#277362", "GitHubブランチ"],
  ]);
  assert.deepEqual(source, before);
});

test("GitHub graph matches the previous ordering for shuffled merges, duplicates and cyclic remainders", () => {
  let seed = 42;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
  for (let sample = 0; sample < 64; sample++) {
    const source = Array.from({ length: 40 }, (_, i) => {
      const parents = i ? [1 + Math.floor(random() * i)] : [];
      if (i > 2) parents.push(1 + Math.floor(random() * i));
      if (i % 9 === 0) parents.push(999);
      return graphCommit(i + 1, parents);
    });
    for (let i = source.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [source[i], source[j]] = [source[j], source[i]];
    }
    source.push({ ...source[7], title: "Last duplicate wins" });
    if (sample % 2) source.push(graphCommit(100, [101]), graphCommit(101, [100]));
    const expected = referenceOrder(source);
    const graph = githubGraph(source, []);
    assert.deepEqual(graph.commits.map((c) => c.id), expected.map((c) => c.sha));
    assert.deepEqual(graph.commits.map((c) => [c.title, c.parents]), expected.map((c) => [c.title, c.parents]));
  }
});

test("GitHub graph handles a 3000-commit history with every parent relationship intact", () => {
  const source = Array.from({ length: 3000 }, (_, i) => graphCommit(3000 - i, i < 2999 ? [2999 - i] : []));
  const graph = githubGraph(source, []);
  assert.deepEqual(graph.commits.map((c) => [c.id, c.parents]), source.map((c) => [c.sha, c.parents]));
  assert.ok(graph.commits.every((c) => c.lane === 0));
});

test("loopback API rejects cross-site, malformed and repository-write requests", async () => {
  const service = new GitHubService(),
    middleware = githubMiddleware(service);
  const server = createServer(
    (req, res) =>
      void middleware(req, res, () => {
        res.writeHead(404);
        res.end();
      }),
  );
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const base = `http://127.0.0.1:${address.port}/api/github/`;
  const headers = {
    "Content-Type": "application/json",
    "X-Grove-Request": "1",
  };
  try {
    assert.equal(
      (
        await fetch(`${base}status`, {
          method: "POST",
          headers: { ...headers, Origin: "https://evil.invalid" },
          body: "{}",
        })
      ).status,
      403,
    );
    assert.equal(
      (await fetch(`${base}status`, { method: "POST", headers, body: "{" }))
        .status,
      400,
    );
    assert.equal(
      (await fetch(`${base}merge`, { method: "POST", headers, body: "{}" }))
        .status,
      404,
    );
    assert.equal(
      (
        await fetch(`${base}start`, {
          method: "POST",
          headers,
          body: JSON.stringify({ mode: "live" }),
        })
      ).status,
      409,
    );
  } finally {
    server.close();
    server.closeAllConnections();
    await once(server, "close");
    service.dispose();
  }
});

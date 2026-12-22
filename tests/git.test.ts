import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  mkdir, mkdtemp, writeFile, readFile, readdir, rm, stat,
} from "node:fs/promises";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { tmpdir } from "node:os";
import { join, resolve, dirname, basename } from "node:path";
import { createServer } from "node:http";
import { once } from "node:events";
import {
  assignLanes,
  readRepository,
  readCommitFiles,
  readPatch,
  parseNumstat,
  GitReadError,
  GitDiffSizeError,
} from "../server/git.ts";
import { gitMiddleware } from "../server/git-api.ts";

const exec = promisify(execFile);
async function fixture() {
  const base = resolve(process.env.GROVE_TEST_TMP ?? tmpdir());
  await mkdir(base, { recursive: true });
  const path = await mkdtemp(join(base, "grove-test-"));
  const git = async (...args: string[]) =>
    (
      await exec("git", ["-C", path, ...args], {
        encoding: "utf8",
        windowsHide: true,
        env: {
          ...process.env,
          GIT_OPTIONAL_LOCKS: "0",
          GIT_AUTHOR_NAME: "Grove Test",
          GIT_AUTHOR_EMAIL: "grove@example.test",
          GIT_COMMITTER_NAME: "Grove Test",
          GIT_COMMITTER_EMAIL: "grove@example.test",
        },
      })
    ).stdout.trim();
  await git("init", "-b", "main");
  return {
    path,
    git,
    async cleanup() {
      if (
        dirname(resolve(path)) !== base ||
        !basename(path).startsWith("grove-test-")
      )
        throw new Error("Unsafe fixture cleanup");
      await rm(path, { recursive: true, force: true });
    },
  };
}

test("reads real branches, merge parents, messages and diffs without modifying the repository", async () => {
  const f = await fixture();
  try {
    const empty = await readRepository(f.path, "empty");
    assert.equal(empty.commits.length, 0);
    assert.equal(empty.currentBranch, "main");
    await writeFile(join(f.path, "土台.txt"), "first\n");
    await writeFile(join(f.path, "image.bin"), Buffer.from([0, 1, 2, 0]));
    await f.git("add", ".");
    await f.git("commit", "-m", "土台をつくる");
    const first = await f.git("rev-parse", "HEAD");
    await f.git("checkout", "-b", "feature/search");
    await writeFile(join(f.path, "search result.txt"), "search\n");
    await f.git("add", ".");
    await f.git(
      "commit",
      "-m",
      "検索を追加",
      "-m",
      "背景の説明\n改行も保持する",
    );
    const feature = await f.git("rev-parse", "HEAD");
    await f.git("checkout", "main");
    await writeFile(join(f.path, "土台.txt"), "first\nmain\n");
    await f.git("add", ".");
    await f.git("commit", "-m", "mainの変更");
    await f.git("merge", "--no-ff", "feature/search", "-m", "検索を合流");
    await writeFile(join(f.path, "uncommitted.txt"), "not a branch commit\n");
    await f.git(
      "stash",
      "push",
      "--include-untracked",
      "-m",
      "表示対象外の作業",
    );
    const before = await f.git("status", "--porcelain");
    const beforeHead = await f.git("rev-parse", "HEAD");
    const indexTime = (await stat(join(f.path, ".git", "index"))).mtimeMs;
    const repo = await readRepository(f.path, "fixture");
    assert.equal(repo.commits.length, 4);
    assert.equal(repo.commits[0].parents.length, 2);
    assert.equal(repo.branches.length, 2);
    assert.equal(repo.hasMore, false);
    assert.equal(
      repo.commits.find((c) => c.id === feature)?.description,
      "背景の説明\n改行も保持する",
    );
    const indices = new Map(repo.commits.map((c, i) => [c.id, i]));
    for (const c of repo.commits)
      for (const parent of c.parents)
        assert.ok(indices.get(parent)! > indices.get(c.id)!);
    assert.ok(new Set(repo.commits.map((c) => c.lane)).size > 1);
    const rootFiles = await readCommitFiles(repo.path, first);
    assert.equal(
      rootFiles.files.find((f) => f.name === "image.bin")?.added,
      null,
    );
    assert.ok(rootFiles.files.some((f) => f.name === "土台.txt"));
    const mergeFiles = await readCommitFiles(repo.path, repo.commits[0].id);
    assert.deepEqual(
      mergeFiles.files.map((f) => f.name),
      ["search result.txt"],
    );
    const patch = await readPatch(repo.path, feature, "search result.txt");
    assert.ok(patch.patch.includes("+search"));
    assert.equal(patch.truncated, false);
    const limited = await readRepository(f.path, "limited", 2);
    assert.equal(limited.commits.length, 2);
    assert.equal(limited.hasMore, true);
    await assert.rejects(() =>
      readPatch(repo.path, "--output=bad", "search result.txt"),
    );
    assert.equal(await f.git("status", "--porcelain"), before);
    assert.equal(await f.git("rev-parse", "HEAD"), beforeHead);
    assert.equal(
      (await stat(join(f.path, ".git", "index"))).mtimeMs,
      indexTime,
    );
    await f.git("checkout", "--detach", feature);
    const detached = await readRepository(f.path, "detached");
    assert.equal(detached.currentBranch, null);
    assert.equal(detached.head, feature);
    const linked = join(f.path, "linked-worktree");
    await f.git("worktree", "add", "--detach", linked, first);
    const worktree = await readRepository(linked, "worktree");
    assert.equal(worktree.head, first);
    assert.ok(worktree.commits.some((c) => c.id === first));
  } finally {
    await f.cleanup();
  }
});

test("oversized diffs have a distinct bounded error while ordinary and truncated diffs remain readable", async () => {
  const f = await fixture();
  const server = createServer((req, res) => void middleware(req, res, () => {
    res.writeHead(404);
    res.end();
  }));
  const middleware = gitMiddleware(f.path);
  try {
    await writeFile(join(f.path, "huge.txt"), ("x".repeat(99) + "\n").repeat(90_000));
    await writeFile(join(f.path, "medium.txt"), ("m".repeat(99) + "\n").repeat(15_000));
    await writeFile(join(f.path, "small.txt"), "ordinary\n");
    await f.git("add", ".");
    await f.git("commit", "-m", "diff boundaries");
    const sha = await f.git("rev-parse", "HEAD");
    await assert.rejects(() => readPatch(f.path, sha, "huge.txt"), (error: unknown) =>
      error instanceof GitDiffSizeError && /別のファイルを選んで/.test(error.message));
    const medium = await readPatch(f.path, sha, "medium.txt");
    assert.equal(medium.truncated, true);
    assert.ok(medium.patch.length <= 120_000 && medium.patch.split("\n").length <= 600);
    assert.equal((await readPatch(f.path, sha, "small.txt")).truncated, false);
    await assert.rejects(() => readPatch(f.path, "a".repeat(40), "small.txt"), (error: unknown) =>
      error instanceof GitReadError && !(error instanceof GitDiffSizeError));
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    assert.ok(address && typeof address === "object");
    const request = (route: string, input: object) => fetch(`http://127.0.0.1:${address.port}/api/git/${route}`, {
      method: "POST", headers: { "Content-Type": "application/json", "X-Grove-Request": "1" },
      body: JSON.stringify(input),
    });
    const opened = await (await request("open", {})).json() as { id: string };
    const response = await request("patch", { repositoryId: opened.id, sha, file: "huge.txt" });
    assert.equal(response.status, 422);
    const fault = await response.json() as { code: string; error: string };
    assert.equal(fault.code, "DIFF_TOO_LARGE");
    assert.match(fault.error, /この差分は大きいため/);
    const ordinaryError = await request("patch", { repositoryId: opened.id, sha: "a".repeat(40), file: "small.txt" });
    assert.equal(ordinaryError.status, 422);
    assert.equal((await ordinaryError.json() as { code?: string }).code, undefined);
    assert.equal(await f.git("status", "--porcelain"), "");
    assert.equal(await f.git("rev-parse", "HEAD"), sha);
  } finally {
    if (server.listening) {
      server.close(); server.closeAllConnections();
      await once(server, "close");
    }
    await f.cleanup();
  }
});

test("partial clones reject missing blobs without fetching, network requests or object writes", async () => {
  const f = await fixture();
  const partial = join(f.path, "partial");
  let requests = 0;
  const server = createServer((_req, res) => {
    requests++;
    res.writeHead(500);
    res.end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const inherited = process.env.GIT_NO_LAZY_FETCH;
  try {
    await writeFile(
      join(f.path, "missing.txt"),
      "blob deliberately omitted by the filter\n",
    );
    await f.git("add", "missing.txt");
    await f.git("commit", "-m", "Partial clone fixture");
    const sha = await f.git("rev-parse", "HEAD");
    const blob = await f.git("rev-parse", "HEAD:missing.txt");
    await f.git("config", "uploadpack.allowFilter", "true");
    const source = pathToFileURL(f.path).href;
    await f.git(
      "-c", "protocol.file.allow=always", "clone", "--no-local",
      "--no-checkout", "--filter=blob:none", "--", source, partial,
    );
    await f.git("-C", partial, "config", "protocol.file.allow", "always");
    assert.equal(
      await f.git("-C", partial, "config", "remote.origin.promisor"), "true",
    );
    const missingBlob = () =>
      exec("git", ["--no-lazy-fetch", "-C", partial, "cat-file", "-e", blob], {
        windowsHide: true,
        // Also prove the option works when the environment switch is ineffective.
        env: { ...process.env, GIT_NO_LAZY_FETCH: "0", GIT_TERMINAL_PROMPT: "0" },
      });
    await assert.rejects(missingBlob);
    const objects = join(partial, ".git", "objects");
    const snapshot = async () => {
      const entries = await readdir(objects, { recursive: true });
      const files = await Promise.all(
        entries.map(async (entry) => {
          const path = join(objects, entry);
          if (!(await stat(path)).isFile()) return null;
          const hash = createHash("sha256").update(await readFile(path)).digest("hex");
          return `${entry}:${hash}`;
        }),
      );
      return files.filter((entry) => entry !== null).sort();
    };
    // An inherited opt-out must not override grove's read-only boundary.
    process.env.GIT_NO_LAZY_FETCH = "0";
    for (const remote of [source, `http://127.0.0.1:${address.port}/must-not-fetch`]) {
      await f.git("-C", partial, "remote", "set-url", "origin", remote);
      const before = await snapshot();
      const repository = await readRepository(partial, "partial");
      assert.equal(repository.head, sha);
      await assert.rejects(() => readCommitFiles(partial, sha), GitReadError);
      await assert.rejects(
        () => readPatch(partial, sha, "missing.txt"), GitReadError,
      );
      assert.deepEqual(await snapshot(), before);
      assert.equal(requests, 0);
      await assert.rejects(missingBlob);
    }
  } finally {
    if (inherited === undefined) delete process.env.GIT_NO_LAZY_FETCH;
    else process.env.GIT_NO_LAZY_FETCH = inherited;
    server.close();
    server.closeAllConnections();
    await once(server, "close");
    await f.cleanup();
  }
});

test("simulated unsupported Git refuses all reads with update guidance and never retries without the option", async () => {
  const f = await fixture();
  try {
    // Isolate the process-boundary mock so real-Git tests keep their own execFile.
    await exec(process.execPath, ["--input-type=module", "-e", `
      import assert from "node:assert/strict";
      import childProcess from "node:child_process";
      import { syncBuiltinESMExports } from "node:module";
      import { promisify } from "node:util";
      import { createServer } from "node:http";
      import { once } from "node:events";
      const path = ${JSON.stringify(f.path)};
      const sha = "a".repeat(40);
      const calls = [];
      let failure = "all";
      const stub = () => { throw new Error("Unexpected callback execFile"); };
      Object.defineProperty(stub, promisify.custom, {
        value: async (command, args, options) => {
          calls.push(args);
          assert.equal(command, "git");
          assert.ok(args.indexOf("--no-lazy-fetch") >= 0);
          assert.ok(args.indexOf("--no-lazy-fetch") < args.indexOf("-C"));
          assert.equal(options.env.GIT_NO_LAZY_FETCH, "1");
          assert.equal(options.env.LC_ALL, "C");
          assert.equal(options.shell, false);
          if (failure === "all" ||
              (failure === "symbolic-ref" && args.includes("symbolic-ref")) ||
              (failure === "HEAD" && args.includes("--verify"))) {
            throw Object.assign(new Error("simulated old Git"), {
              code: 129,
              stderr: "unknown option: --no-lazy-fetch\\nusage: git ...\\n",
            });
          }
          let stdout = "";
          if (args.includes("--show-toplevel")) stdout = path;
          else if (args.includes("--verify")) stdout = sha;
          else if (args.includes("symbolic-ref")) stdout = "main";
          return { stdout, stderr: "" };
        },
      });
      childProcess.execFile = stub;
      syncBuiltinESMExports();
      const { readRepository, readCommitFiles, readPatch, GitReadError } =
        await import(${JSON.stringify(new URL("../server/git.ts", import.meta.url).href)});
      const { gitMiddleware } =
        await import(${JSON.stringify(new URL("../server/git-api.ts", import.meta.url).href)});
      const updateMessage = "このGitは安全な読み取りに必要な --no-lazy-fetch に対応していません。Gitを更新してサーバーを再起動してください。処理は停止し、不足オブジェクトは自動取得しません。";
      const isUpdateError = (error) =>
        error instanceof GitReadError && error.message === updateMessage;
      for (const read of [
        () => readRepository(path, "old-git"),
        () => readCommitFiles(path, sha),
        () => readPatch(path, sha, "missing.txt"),
      ]) {
        calls.length = 0;
        await assert.rejects(read, isUpdateError);
        assert.equal(calls.length, 1, "Unsupported Git must not be retried");
      }
      // Even errors in optional HEAD/branch probes must stop the read.
      for (const [probe, expectedCalls] of [["symbolic-ref", 3], ["HEAD", 4]]) {
        failure = probe;
        calls.length = 0;
        await assert.rejects(() => readRepository(path, "old-git"), isUpdateError);
        assert.equal(calls.length, expectedCalls);
        assert.ok(!calls.some((args) => args.includes("log")));
      }
      failure = "all";
      calls.length = 0;
      const middleware = gitMiddleware(path);
      const server = createServer((req, res) => void middleware(req, res, () => {
        res.writeHead(404);
        res.end();
      }));
      server.listen(0, "127.0.0.1");
      await once(server, "listening");
      try {
        const url = "http://127.0.0.1:" + server.address().port + "/api/git/open";
        const response = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Grove-Request": "1" },
          body: "{}",
        });
        assert.equal(response.status, 422);
        assert.deepEqual(await response.json(), { error: updateMessage });
        assert.equal(calls.length, 1);
      } finally {
        server.close();
        server.closeAllConnections();
        await once(server, "close");
      }
    `], {
      encoding: "utf8",
      windowsHide: true,
      timeout: 15_000,
      env: { ...process.env, GIT_NO_LAZY_FETCH: "0", LC_ALL: "ja_JP.UTF-8" },
    });
  } finally {
    await f.cleanup();
  }
});

test("numstat preserves special names and lane allocation reuses available lanes", () => {
  const stats = parseNumstat("2\t1\tpath with\ttab.txt\0-\t-\t画像.png\0");
  assert.equal(stats.files[0].name, "path with\ttab.txt");
  assert.equal(stats.files[1].added, null);
  assert.deepEqual(assignLanes([]), []);
});

test("local API rejects foreign origins and reads only explicitly opened repositories", async () => {
  const f = await fixture();
  const middleware = gitMiddleware(f.path);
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
  const url = `http://127.0.0.1:${address.port}`;
  const headers = {
    "Content-Type": "application/json",
    "X-Grove-Request": "1",
  };
  try {
    const foreign = await fetch(`${url}/api/git/open`, {
      method: "POST",
      headers: { ...headers, Origin: "https://example.test" },
      body: "{}",
    });
    assert.equal(foreign.status, 403);
    const missingHeader = await fetch(`${url}/api/git/open`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    assert.equal(missingHeader.status, 403);
    const open = await fetch(`${url}/api/git/open`, {
      method: "POST",
      headers,
      body: "{}",
    });
    assert.equal(open.status, 200);
    const result = (await open.json()) as { id: string; commits: unknown[] };
    assert.ok(result.id);
    assert.equal(result.commits.length, 0);
    const wrongSession = await fetch(`${url}/api/git/files`, {
      method: "POST",
      headers,
      body: JSON.stringify({ repositoryId: "unknown", sha: "a".repeat(40) }),
    });
    assert.equal(wrongSession.status, 409);
    const invalid = await fetch(`${url}/api/git/open`, {
      method: "POST",
      headers,
      body: JSON.stringify({ path: join(f.path, "does-not-exist") }),
    });
    assert.equal(invalid.status, 422);
  } finally {
    server.close();
    server.closeAllConnections();
    await once(server, "close");
    await f.cleanup();
  }
});

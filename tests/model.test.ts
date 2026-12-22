import test from "node:test";
import assert from "node:assert/strict";
import {
  ancestry,
  branchHistory,
  branches,
  commits,
  isStale,
  pullRequests,
  runs,
  searchAll,
} from "../src/model.ts";

test("graph is a topologically ordered DAG with valid branch tips and references", () => {
  const ids = new Set(commits.map((c) => c.id));
  assert.equal(ids.size, commits.length);
  for (const [index, commit] of commits.entries()) {
    for (const parent of commit.parents) {
      assert.ok(ids.has(parent), `missing parent ${parent}`);
      assert.ok(
        commits.findIndex((c) => c.id === parent) > index,
        "parent must be older than child",
      );
    }
    assert.ok(branches.some((b) => b.id === commit.branch));
    if (commit.pr) assert.ok(pullRequests.some((pr) => pr.id === commit.pr));
  }
  for (const branch of branches) assert.ok(ids.has(branch.tip));
  for (const run of runs) {
    if (run.commitId) assert.ok(ids.has(run.commitId));
    if (run.pr) assert.ok(pullRequests.some((pr) => pr.id === run.pr));
  }
});

test("branch focus follows shared ancestry and both parents of a merge", () => {
  const feature = branchHistory("command");
  assert.ok(feature.has("c18"));
  assert.ok(feature.has("c16"));
  assert.ok(feature.has("c09"));
  assert.ok(!feature.has("c17"));
  const main = ancestry("c17");
  assert.ok(main.has("c15"), "workspace merge parent included");
  assert.ok(main.has("c13"), "focus merge parent included");
  assert.ok(!main.has("c18"), "unmerged feature excluded");
});

test("stale means open and untouched for at least three days", () => {
  assert.deepEqual(
    pullRequests
      .filter(isStale)
      .map((pr) => pr.id)
      .sort(),
    [37, 40],
  );
  const base = pullRequests[0];
  assert.equal(isStale({ ...base, updatedDays: 2 }), false);
  assert.equal(isStale({ ...base, updatedDays: 3 }), true);
  assert.equal(isStale({ ...base, updatedDays: 20, state: "draft" }), false);
  assert.equal(isStale({ ...base, updatedDays: 20, state: "merged" }), false);
});

test("global search resolves PR numbers, SHA, authors, branches and Actions", () => {
  assert.ok(
    searchAll("#40").some(
      (r) => r.selection?.kind === "pr" && r.selection.id === 40,
    ),
  );
  assert.ok(
    searchAll("A8F32E1").some(
      (r) => r.selection?.kind === "commit" && r.selection.id === "c18",
    ),
  );
  assert.ok(searchAll("alpha").some((r) => r.kind === "pr"));
  assert.ok(searchAll("feat/command-menu").some((r) => r.kind === "branch"));
  assert.ok(
    searchAll("#119").some(
      (r) => r.selection?.kind === "run" && r.selection.id === 119,
    ),
  );
  assert.equal(searchAll("存在しない検索語").length, 0);
  assert.ok(searchAll("  ").every((r) => r.kind === "pr"));
});

import type { Branch, Commit } from "./model.ts";
import type {
  GitHubBranch,
  GitHubCommit,
  GitHubFault,
  GitHubPR,
  GitHubResult,
  GitHubReview,
} from "./github-types.ts";
import { assignLanes } from "./graph.ts";
export const githubColors = [
  "#277362",
  "#7d70b4",
  "#c68b48",
  "#5687ad",
  "#a0657c",
  "#788044",
];
const dateFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit",
});
const timeFormat = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit",
});
export function githubGraph(source: GitHubCommit[], branches: GitHubBranch[]) {
  const nodes = new Map(source.map((commit) => [commit.sha, { commit, children: 0, round: 0 }]));
  for (const { commit } of nodes.values())
    for (const id of commit.parents) {
      const parent = nodes.get(id);
      if (parent) parent.children++;
    }
  const ready = [...nodes.values()].filter((node) => node.children === 0);
  for (let i = 0; i < ready.length; i++) {
    const node = ready[i];
    for (const id of node.commit.parents) {
      const parent = nodes.get(id);
      if (!parent) continue;
      parent.round = Math.max(parent.round, node.round + 1);
      if (--parent.children === 0) ready.push(parent);
    }
  }
  // Preserve the original batch ordering: source order within each ready round.
  // Any cyclic remainder keeps the original fallback's insertion order as well.
  const rounds: GitHubCommit[][] = [], remainder: GitHubCommit[] = [];
  for (const node of nodes.values()) {
    if (node.children) remainder.push(node.commit);
    else (rounds[node.round] ??= []).push(node.commit);
  }
  const ordered = [...rounds.flat(), ...remainder];
  const commits = assignLanes(
    ordered.map(
      (c) =>
        ({
          id: c.sha,
          sha: c.sha.slice(0, 8),
          title: c.title,
          description: c.message,
          author: c.author,
          initials: c.author
            .split(/\s+/)
            .map((x) => Array.from(x)[0] ?? "")
            .slice(0, 2)
            .join("")
            .toUpperCase(),
          date: dateFormat.format(new Date(c.date)),
          time: timeFormat.format(new Date(c.date)),
          lane: 0,
          branch: "",
          parents: c.parents,
          files: [],
        }) satisfies Commit,
    ),
  );
  const refs: Branch[] = branches.map((b, i) => ({
    id: `refs/heads/${b.name}`,
    name: b.name,
    tip: b.sha,
    color:
      githubColors[
        (commits.find((c) => c.id === b.sha)?.lane ?? i) % githubColors.length
      ],
    state: b.protected ? "保護されたブランチ" : "GitHubブランチ",
  }));
  for (const c of commits) {
    const tip = refs.find((b) => b.tip === c.id);
    if (tip) c.branch = tip.id;
  }
  return { commits, branches: refs };
}
export function reviewSummary(reviews: GitHubReview[], head: string) {
  const latest = new Map<string, GitHubReview>();
  for (const review of reviews) {
    if (["APPROVED", "CHANGES_REQUESTED", "DISMISSED"].includes(review.state)) {
      const old = latest.get(review.author);
      if (!old || old.submittedAt <= review.submittedAt)
        latest.set(review.author, review);
    }
  }
  const values = [...latest.values()];
  return {
    approved: values.filter((r) => r.state === "APPROVED").length,
    changes: values.filter((r) => r.state === "CHANGES_REQUESTED").length,
    atHead: values.filter((r) => r.state === "APPROVED" && r.commitSha === head)
      .length,
  };
}
export function localMatch(sha: string, local: Commit[]) {
  return local.find((c) => c.id === sha);
}

export type PrEvidence =
  | { available: true; text: string; expiresAt: number }
  | { available: false; reason: string };

/** One state label for both the PR detail badge and the evidence. */
export function prEvidenceState(pr: GitHubPR): "Merged" | "Closed" | "Draft" | "Open" | null {
  if (!["open", "closed"].includes(pr.state) || typeof pr.merged !== "boolean" || typeof pr.draft !== "boolean" ||
      (pr.merged && (pr.state !== "closed" || pr.draft))) return null;
  return pr.merged ? "Merged" : pr.state === "closed" ? "Closed" : pr.draft ? "Draft" : "Open";
}

/** Only the six reviewed metadata fields, from the currently selected PR. */
export function prReviewEvidence(
  repository: string,
  number: number,
  result: GitHubResult<GitHubPR> | null,
  loading: boolean,
  error: GitHubFault | null,
  now = Date.now(),
): PrEvidence {
  const unavailable = (reason: string): PrEvidence => ({ available: false, reason });
  if (loading) return unavailable("取得中はコピーできません。");
  if (error || result?.error) return unavailable("取得失敗時はコピーできません。");
  if (!result?.data) return unavailable("PR情報は未取得です。");
  if (result.source !== "live") return unavailable("モックデータは証跡としてコピーできません。");
  const ttl = result.ttlMs ?? 60_000;
  const expiry = result.fetchedAt + ttl;
  if (result.stale || !Number.isSafeInteger(result.fetchedAt) || result.fetchedAt <= 0 ||
      !Number.isSafeInteger(ttl) || ttl <= 0 || !Number.isSafeInteger(expiry) ||
      !Number.isFinite(now) || result.fetchedAt > now || now >= expiry ||
      !Number.isFinite(new Date(result.fetchedAt).getTime())) {
    return unavailable("取得情報が古いか、取得日時を確認できません。");
  }
  const pr = result.data;
  const state = prEvidenceState(pr);
  if (typeof repository !== "string" || !/^[a-z0-9][a-z0-9-]*\/[a-z0-9_.-]+$/i.test(repository) ||
      repository.endsWith("/.") || repository.endsWith("/..") ||
      !Number.isSafeInteger(number) || number <= 0 || pr.number !== number ||
      typeof pr.url !== "string" || pr.url.toLowerCase() !== `https://github.com/${repository}/pull/${number}`.toLowerCase() ||
      // Full SHA-1 or SHA-256 hex length only: intermediate lengths are not full IDs.
      typeof pr.headSha !== "string" || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(pr.headSha) ||
      state === null) {
    return unavailable("PRの対象・完全SHA・状態を確認できません。");
  }
  return { available: true, expiresAt: expiry, text: [
    `リポジトリ: ${repository}`,
    `PR: #${number}`,
    `URL: ${pr.url}`,
    `Head SHA: ${pr.headSha}`,
    `状態: ${state}`,
    `取得日時 (UTC): ${new Date(result.fetchedAt).toISOString()}`,
  ].join("\n") };
}

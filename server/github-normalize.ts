import type {
  GitHubBranch,
  GitHubComment,
  GitHubCommit,
  GitHubJob,
  GitHubPR,
  GitHubRepo,
  GitHubReview,
  GitHubRun,
  Installation,
} from "../src/github-types.ts";
type Row = Record<string, unknown>;
export function row(value: unknown): Row {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Invalid GitHub response");
  return value as Row;
}
export function rows(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error("Invalid GitHub list");
  return value;
}
const text = (v: unknown) => (typeof v === "string" ? v : "");
const number = (v: unknown) => (typeof v === "number" ? v : 0);
function required(value: unknown): asserts value {
  if (!value) throw new Error("Missing required GitHub field");
}
const user = (v: unknown) =>
  v && typeof v === "object" ? text((v as Row).login) : "";
const link = (v: unknown) => {
  try {
    const url = new URL(text(v));
    return url.protocol === "https:" && url.hostname === "github.com"
      ? url.href
      : "";
  } catch {
    return "";
  }
};
export function installation(v: unknown): Installation {
  const d = row(v);
  required(number(d.id) > 0 && user(d.account));
  return {
    id: number(d.id),
    account: user(d.account),
    suspended: !!d.suspended_at,
  };
}
export function repository(v: unknown): GitHubRepo {
  const d = row(v);
  required(
    number(d.id) > 0 &&
      /^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/.test(text(d.full_name)) &&
      typeof d.private === "boolean",
  );
  return {
    id: number(d.id),
    fullName: text(d.full_name),
    description: text(d.description),
    private: d.private === true,
    defaultBranch: text(d.default_branch),
    url: link(d.html_url),
    archived: d.archived === true,
  };
}
export function branch(v: unknown): GitHubBranch {
  const d = row(v);
  required(text(d.name) && /^[a-f0-9]{40,64}$/.test(text(row(d.commit).sha)));
  return {
    name: text(d.name),
    sha: text(row(d.commit).sha),
    protected: d.protected === true,
  };
}
export function commit(v: unknown): GitHubCommit {
  const d = row(v),
    c = row(d.commit),
    a = row(c.author);
  const message = text(c.message);
  required(
    /^[a-f0-9]{40,64}$/.test(text(d.sha)) &&
      Number.isFinite(Date.parse(text(a.date))),
  );
  return {
    sha: text(d.sha),
    title: message.split("\n")[0],
    message,
    author: text(a.name) || user(d.author),
    date: text(a.date),
    parents: rows(d.parents).map((p) => text(row(p).sha)),
    url: link(d.html_url),
    ...(Array.isArray(d.files)
      ? {
          files: d.files.map((f) => {
            const x = row(f);
            return {
              name: text(x.filename),
              additions: number(x.additions),
              deletions: number(x.deletions),
              ...(typeof x.patch === "string"
                ? { patch: x.patch.slice(0, 120_000) }
                : {}),
            };
          }),
        }
      : {}),
  };
}
export function pull(v: unknown): GitHubPR {
  const d = row(v),
    head = row(d.head),
    base = row(d.base);
  required(
    number(d.number) > 0 &&
      text(d.title) &&
      ["open", "closed"].includes(text(d.state)) &&
      /^[a-f0-9]{40,64}$/.test(text(head.sha)),
  );
  return {
    number: number(d.number),
    title: text(d.title),
    body: text(d.body),
    state: text(d.state),
    draft: d.draft === true,
    merged: d.merged === true || !!d.merged_at,
    author: user(d.user),
    updatedAt: text(d.updated_at),
    headSha: text(head.sha),
    baseSha: text(base.sha),
    headRef: text(head.ref),
    baseRef: text(base.ref),
    url: link(d.html_url),
    reviewers: Array.isArray(d.requested_reviewers)
      ? d.requested_reviewers.map(user)
      : [],
    labels: Array.isArray(d.labels)
      ? d.labels.map((l) => text(row(l).name))
      : [],
    ...(typeof d.additions === "number"
      ? {
          additions: d.additions,
          deletions: number(d.deletions),
          changedFiles: number(d.changed_files),
        }
      : {}),
  };
}
export function review(v: unknown): GitHubReview {
  const d = row(v);
  return {
    id: number(d.id),
    author: user(d.user),
    state: text(d.state),
    body: text(d.body),
    submittedAt: text(d.submitted_at),
    commitSha: text(d.commit_id),
  };
}
export function comment(v: unknown): GitHubComment {
  const d = row(v);
  return {
    id: number(d.id),
    author: user(d.user),
    body: text(d.body),
    createdAt: text(d.created_at),
    ...(typeof d.path === "string"
      ? { path: d.path, line: number(d.line) || number(d.original_line) }
      : {}),
  };
}
export function run(v: unknown): GitHubRun {
  const d = row(v);
  required(
    number(d.id) > 0 &&
      text(d.status) &&
      /^[a-f0-9]{40,64}$/.test(text(d.head_sha)),
  );
  return {
    id: number(d.id),
    name: text(d.name),
    number: number(d.run_number),
    title: text(d.display_title),
    status: text(d.status),
    conclusion: typeof d.conclusion === "string" ? d.conclusion : null,
    headSha: text(d.head_sha),
    branch: text(d.head_branch),
    updatedAt: text(d.updated_at),
    event: text(d.event),
    url: link(d.html_url),
  };
}
export function job(v: unknown): GitHubJob {
  const d = row(v);
  required(number(d.id) > 0 && text(d.name) && text(d.status));
  return {
    id: number(d.id),
    name: text(d.name),
    status: text(d.status),
    conclusion: typeof d.conclusion === "string" ? d.conclusion : null,
    steps: Array.isArray(d.steps)
      ? d.steps.map((s) => {
          const x = row(s);
          return {
            name: text(x.name),
            status: text(x.status),
            conclusion: typeof x.conclusion === "string" ? x.conclusion : null,
          };
        })
      : [],
  };
}

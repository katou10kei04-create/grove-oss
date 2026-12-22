import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { realpath, stat } from "node:fs/promises";
import { basename, resolve } from "node:path";
import type { Commit } from "../src/model.ts";
import { assignLanes } from "../src/graph.ts";
export { assignLanes } from "../src/graph.ts";
import type {
  GitCommitFiles,
  GitPatch,
  LocalRepository,
} from "../src/git-types.ts";

const exec = promisify(execFile);
const palette = [
  "#277362",
  "#7d70b4",
  "#c68b48",
  "#5687ad",
  "#a0657c",
  "#788044",
];
export class GitReadError extends Error {}
class GitUpdateRequiredError extends GitReadError {}
class GitOutputLimitError extends GitReadError {}
export class GitDiffSizeError extends GitReadError {}

async function git(path: string, args: string[]): Promise<string> {
  try {
    const { stdout } = await exec(
      "git",
      [
        "--no-pager",
        "--no-optional-locks",
        "--no-lazy-fetch",
        "-c",
        "core.fsmonitor=false",
        "-c",
        "core.quotePath=false",
        "-C",
        path,
        ...args,
      ],
      {
        encoding: "utf8",
        timeout: 15_000,
        maxBuffer: 8 * 1024 * 1024,
        windowsHide: true,
        shell: false,
        env: {
          ...process.env,
          GIT_DIR: undefined,
          GIT_WORK_TREE: undefined,
          GIT_COMMON_DIR: undefined,
          GIT_INDEX_FILE: undefined,
          GIT_NAMESPACE: undefined,
          GIT_OBJECT_DIRECTORY: undefined,
          GIT_ALTERNATE_OBJECT_DIRECTORIES: undefined,
          GIT_TERMINAL_PROMPT: "0",
          GIT_OPTIONAL_LOCKS: "0",
          GIT_NO_LAZY_FETCH: "1",
          GIT_PAGER: "cat",
          // Keep the unsupported-option diagnostic stable for the update hint.
          LC_ALL: "C",
        },
      },
    );
    return stdout;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT")
      throw new GitReadError(
        "Gitが見つかりません。Gitをインストールしてサーバーを再起動してください。",
      );
    const stderr = (error as { stderr?: string }).stderr ?? "";
    if (/^unknown option: --no-lazy-fetch\r?$/m.test(stderr))
      throw new GitUpdateRequiredError(
        "このGitは安全な読み取りに必要な --no-lazy-fetch に対応していません。Gitを更新してサーバーを再起動してください。処理は停止し、不足オブジェクトは自動取得しません。",
      );
    if (code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER")
      throw new GitOutputLimitError("Gitの出力が表示上限を超えました。");
    throw new GitReadError(
      "Gitの情報を読み取れませんでした。不足オブジェクトは自動取得しません。リポジトリの状態や読み取り権限を確認してください。大きな差分や処理時間の超過も考えられます。",
    );
  }
}

export function parseLog(output: string): Commit[] {
  const fields = output.split("\0");
  const commits: Commit[] = [];
  for (let i = 0; i + 5 < fields.length; i += 6) {
    const [sha, parentText, author, dateTime, title, body] = fields.slice(
      i,
      i + 6,
    );
    if (!/^[a-f0-9]{40,64}$/.test(sha))
      throw new GitReadError("Git履歴の形式を読み取れませんでした。");
    commits.push({
      id: sha,
      sha: sha.slice(0, 8),
      parents: parentText ? parentText.split(" ") : [],
      author,
      initials: author
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((part) => Array.from(part)[0] ?? "")
        .join("")
        .toUpperCase(),
      date: dateTime.slice(0, 10),
      time: dateTime.slice(11, 16),
      title: title || "（メッセージなし）",
      description: body.trim() || title || "このコミットには説明がありません。",
      lane: 0,
      branch: "",
      files: [],
    });
  }
  return assignLanes(commits);
}

export function parseNumstat(output: string): GitCommitFiles {
  const records = output.split("\0").filter(Boolean);
  return {
    files: records.slice(0, 500).map((record) => {
      const first = record.indexOf("\t");
      const second = record.indexOf("\t", first + 1);
      return {
        name: record.slice(second + 1),
        added:
          record.slice(0, first) === "-"
            ? null
            : Number(record.slice(0, first)),
        removed:
          record.slice(first + 1, second) === "-"
            ? null
            : Number(record.slice(first + 1, second)),
      };
    }),
    truncated: records.length > 500,
  };
}

export async function readRepository(
  inputPath: string,
  id: string,
  limit = 200,
): Promise<LocalRepository> {
  let path: string;
  try {
    path = await realpath(resolve(inputPath));
    if (!(await stat(path)).isDirectory()) throw new Error();
  } catch {
    throw new GitReadError(
      "フォルダが見つかりません。サーバーを動かしているPC上のフォルダを指定してください。",
    );
  }
  let root: string;
  try {
    root = (await git(path, ["rev-parse", "--show-toplevel"])).trim();
  } catch (error) {
    if (
      error instanceof GitUpdateRequiredError ||
      (error instanceof GitReadError && error.message.startsWith("Gitが"))
    )
      throw error;
    throw new GitReadError(
      "このフォルダはGitリポジトリではありません。作業フォルダか、その配下のフォルダを指定してください。",
    );
  }
  const [refs, branch] = await Promise.all([
    git(root, [
      "for-each-ref",
      "--format=%(refname)%00%(objectname)",
      "refs/heads",
      "refs/remotes",
    ]),
    git(root, ["symbolic-ref", "--quiet", "--short", "HEAD"]).catch((error) => {
      if (error instanceof GitUpdateRequiredError) throw error;
      return "";
    }),
  ]);
  const head = await git(root, ["rev-parse", "--verify", "HEAD"])
    .then((v) => v.trim())
    .catch((error) => {
      if (error instanceof GitUpdateRequiredError) throw error;
      return null;
    });
  const history =
    head || refs.trim()
      ? await git(root, [
          "log",
          "--branches",
          "--remotes",
          ...(head ? ["HEAD"] : []),
          "--topo-order",
          `--max-count=${limit + 1}`,
          "-z",
          "--encoding=UTF-8",
          "--format=%H%x00%P%x00%an%x00%aI%x00%s%x00%b",
          "--",
        ])
      : "";
  const all = parseLog(history);
  const commits = all.slice(0, limit);
  const branchList = refs
    .trim()
    .split("\n")
    .filter(Boolean)
    .flatMap((line, i) => {
      const [ref, tip] = line.replace(/\r$/, "").split("\0");
      if (ref.endsWith("/HEAD")) return [];
      return [
        {
          id: ref,
          name: ref.replace(/^refs\/(heads|remotes)\//, ""),
          tip,
          color:
            palette[
              (commits.find((c) => c.id === tip)?.lane ?? i) % palette.length
            ],
          state: ref.startsWith("refs/remotes/")
            ? "取得済みのリモート参照"
            : ref === `refs/heads/${branch.trim()}`
              ? "現在のブランチ"
              : "ローカルブランチ",
        },
      ];
    });
  for (const commit of commits) {
    const matching = branchList.find((b) => b.tip === commit.id);
    if (matching) commit.branch = matching.id;
  }
  return {
    id,
    path: root,
    name: basename(root),
    head,
    currentBranch: branch.trim() || null,
    branches: branchList,
    commits,
    hasMore: all.length > limit,
    limit,
    loadedAt: new Date().toISOString(),
  };
}

function validateSha(sha: string) {
  if (!/^[a-f0-9]{40,64}$/.test(sha))
    throw new GitReadError("コミットIDが正しくありません。");
}
export async function readCommitFiles(
  path: string,
  sha: string,
): Promise<GitCommitFiles> {
  validateSha(sha);
  return parseNumstat(
    await git(path, [
      "show",
      "--format=",
      "--numstat",
      "-z",
      "--no-renames",
      "--no-ext-diff",
      "--no-textconv",
      "--diff-merges=first-parent",
      sha,
      "--",
    ]),
  );
}
export async function readPatch(
  path: string,
  sha: string,
  file: string,
): Promise<GitPatch> {
  validateSha(sha);
  if (!file || file.length > 4096 || file.includes("\0"))
    throw new GitReadError("ファイル名が正しくありません。");
  const patch = await git(path, [
    "--literal-pathspecs",
    "show",
    "--format=",
    "--no-renames",
    "--no-ext-diff",
    "--no-textconv",
    "--diff-merges=first-parent",
    "--unified=3",
    sha,
    "--",
    file,
  ]).catch((error: unknown) => {
    if (error instanceof GitOutputLimitError)
      throw new GitDiffSizeError(
        "この差分は大きいため、この画面では表示できません。別のファイルを選んでください。",
      );
    throw error;
  });
  const lines = patch.split("\n");
  const limited = lines.slice(0, 600).join("\n").slice(0, 120_000);
  return {
    patch: limited,
    truncated: lines.length > 600 || limited.length < patch.length,
  };
}

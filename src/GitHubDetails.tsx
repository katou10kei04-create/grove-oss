import { useEffect, useState, useSyncExternalStore } from "react";
import type { Selection } from "./model.ts";
import type { LocalRepository } from "./git-types.ts";
import { useDetailFocus } from "./explorer-focus.ts";
import type {
  GitHubComment,
  GitHubCommit,
  GitHubFault,
  GitHubJob,
  GitHubLog,
  GitHubPR,
  GitHubRepo,
  GitHubResult,
  GitHubReview,
  GitHubRun,
} from "./github-types.ts";
import { useGitHubResource } from "./github-client.ts";
import { reviewSummary, localMatch, prReviewEvidence, prEvidenceState } from "./github-model.ts";
import {
  BodyText,
  DataState,
  More,
  RunBadge,
  githubTime,
} from "./github-ui.tsx";
import { Avatar } from "./components.tsx";
import { Icon } from "./icons.tsx";
export interface GitHubSearchItem {
  key: string;
  title: string;
  text: string;
  selection: Selection;
  focus?: {
    section: "overview" | "comments" | "commits" | "log";
    jobId?: number;
  };
}
type Props = {
  focus?: GitHubSearchItem["focus"];
  repo: GitHubRepo;
  selection: Selection;
  onSelect: (s: Selection) => void;
  onClose: () => void;
  local: LocalRepository | null;
  onLocalCommit: (sha: string) => void;
  knownRuns: GitHubRun[];
  onRuns: (sha: string) => void;
  onIndex: (items: GitHubSearchItem[]) => void;
};
export default function GitHubDetails(props: Props) {
  const panel = useDetailFocus(
    `${props.repo.fullName}-${props.selection.kind}-${props.selection.id}`,
  );
  return (
    <aside
      ref={panel}
      tabIndex={-1}
      className="detail-panel github-details"
      aria-label="GitHub情報の詳細"
    >
      <div className="detail-top">
        <span>
          <Icon
            name={
              props.selection.kind === "commit"
                ? "commit"
                : props.selection.kind === "pr"
                  ? "pr"
                  : "play"
            }
            size={16}
          />
          {props.selection.kind === "commit"
            ? "コミット"
            : props.selection.kind === "pr"
              ? "Pull Request"
              : "Actions"}
          の詳細
        </span>
        <button
          className="icon-button"
          aria-label="詳細を閉じる"
          onClick={props.onClose}
        >
          <Icon name="close" size={17} />
        </button>
      </div>
      <div
        className="detail-scroll"
        key={`${props.repo.fullName}-${props.selection.kind}-${props.selection.id}`}
      >
        {props.selection.kind === "commit" ? (
          <RemoteCommit {...props} sha={props.selection.id} />
        ) : props.selection.kind === "pr" ? (
          <RemotePR {...props} number={props.selection.id} />
        ) : (
          <RemoteRun {...props} runId={props.selection.id} />
        )}
      </div>
      <div className="detail-foot">
        <Icon name="lock" size={13} />
        読み取り専用 · 必要な情報だけを取得
      </div>
    </aside>
  );
}
function RemoteCommit({
  repo,
  sha,
  onSelect,
  local,
  onLocalCommit,
  knownRuns,
  onRuns,
  onIndex,
}: Props & { sha: string }) {
  const info = useGitHubResource<GitHubCommit>("commit", {
    repository: repo.fullName,
    sha,
  });
  const [showPulls, setShowPulls] = useState(false);
  const pulls = useGitHubResource<GitHubPR[]>(
    "commitPulls",
    { repository: repo.fullName, sha },
    showPulls,
  );
  const [file, setFile] = useState("");
  const c = info.result?.data;
  useEffect(() => {
    if (c)
      onIndex([
        {
          key: `commit-${c.sha}`,
          title: c.title,
          text: `${c.message} ${c.author} ${c.sha}`,
          selection: { kind: "commit", id: c.sha },
        },
      ]);
  }, [c, onIndex]);
  return (
    <>
      <DataState {...info} retry={info.reload} />
      {c && (
        <>
          <div className="detail-kicker mono">{c.sha.slice(0, 12)}</div>
          <h2>{c.title}</h2>
          <div className="author-line">
            <Avatar initials={c.author.slice(0, 2).toUpperCase()} />
            <div>
              <strong>{c.author}</strong>
              <span>{githubTime(c.date)}</span>
            </div>
          </div>
          <section className="detail-section">
            <h3>この変更のあらすじ</h3>
            <BodyText>{c.message}</BodyText>
          </section>
          {local && localMatch(c.sha, local.commits) && (
            <button
              className="related-card"
              onClick={() => onLocalCommit(c.sha)}
            >
              <Icon name="repo" />
              <span>
                <strong>ローカルにも同じ変更があります</strong>
                <small>{local.name} · SHAが一致</small>
              </span>
              <Icon name="chevron" size={14} />
            </button>
          )}
          <section className="detail-section">
            <h3>{c.parents.length > 1 ? "合流した流れ" : "ひとつ前の変更"}</h3>
            {c.parents.map((id, i) => (
              <button
                className="connection link-row"
                key={id}
                onClick={() => onSelect({ kind: "commit", id })}
              >
                <Icon name="commit" size={15} />
                <span>
                  {c.parents.length > 1
                    ? i === 0
                      ? "合流先"
                      : "取り込んだ変更"
                    : "親コミット"}{" "}
                  <code>{id.slice(0, 8)}</code>
                </span>
                <Icon name="chevron" size={13} />
              </button>
            ))}
            {!c.parents.length && (
              <p className="micro-note">この履歴の最初のコミットです。</p>
            )}
          </section>
          <section className="detail-section">
            <h3>
              変更ファイル <span>{c.files?.length ?? "未取得"}</span>
            </h3>
            {c.files?.map((f) => (
              <button
                className={`file-row local-file ${file === f.name ? "active" : ""}`}
                key={f.name}
                title={f.name}
                onClick={() => setFile(file === f.name ? "" : f.name)}
              >
                <Icon name="file" size={15} />
                <span>{f.name}</span>
                <small className="addition">+{f.additions}</small>
                <small className="deletion">−{f.deletions}</small>
              </button>
            ))}
            <More
              next={info.result?.nextPage}
              loading={info.loading}
              onMore={info.more}
            />
            {file && (
              <>
                <p className="patch-filename">{file}</p>
                {c.files?.find((f) => f.name === file)?.patch ? (
                  <pre className="git-patch">
                    {c.files.find((f) => f.name === file)!.patch}
                  </pre>
                ) : (
                  <p className="micro-note">
                    このファイルの差分本文はAPIから取得されていません。
                  </p>
                )}
              </>
            )}
          </section>
          <section className="detail-section">
            <h3>関連するPull Request</h3>
            {!showPulls ? (
              <button
                className="outline-button wide"
                onClick={() => setShowPulls(true)}
              >
                この変更が含まれるPRを調べる
              </button>
            ) : (
              <>
                <DataState {...pulls} retry={pulls.reload} />
                {pulls.result?.data.map((p) => (
                  <PRLink key={p.number} pr={p} onSelect={onSelect} />
                ))}
                {pulls.result?.data.length === 0 && (
                  <p className="micro-note">
                    取得した範囲では関連PRがありません。
                  </p>
                )}
                <More
                  next={pulls.result?.nextPage}
                  loading={pulls.loading}
                  onMore={pulls.more}
                />
              </>
            )}
          </section>
          <RelatedRuns
            sha={c.sha}
            runs={knownRuns}
            onSelect={onSelect}
            onRuns={() => onRuns(c.sha)}
          />
        </>
      )}
    </>
  );
}
function PRLink({
  pr,
  onSelect,
}: {
  pr: GitHubPR;
  onSelect: Props["onSelect"];
}) {
  return (
    <button
      className="related-card"
      onClick={() => onSelect({ kind: "pr", id: pr.number })}
    >
      <Icon name="pr" size={17} />
      <span>
        <strong>
          #{pr.number} · {pr.title}
        </strong>
        <small>
          {pr.headRef} / {pr.baseRef}
        </small>
      </span>
      <Icon name="chevron" size={13} />
    </button>
  );
}
function RelatedRuns({
  sha,
  runs,
  onSelect,
  onRuns,
}: {
  sha: string;
  runs: GitHubRun[];
  onSelect: Props["onSelect"];
  onRuns: () => void;
}) {
  const found = runs.filter((r) => r.headSha === sha);
  return (
    <section className="detail-section">
      <h3>この変更のActions</h3>
      {found.map((r) => (
        <button
          className="related-card"
          key={r.id}
          onClick={() => onSelect({ kind: "run", id: r.id })}
        >
          <Icon name="play" size={17} />
          <span>
            <strong>
              {r.name} #{r.number}
            </strong>
            <small>{r.title}</small>
          </span>
          <RunBadge status={r.status} conclusion={r.conclusion} />
        </button>
      ))}
      <button className="text-button" onClick={onRuns}>
        このSHAの実行を取得する
        <Icon name="chevron" size={13} />
      </button>
    </section>
  );
}
// The browser clipboard is shared by PR details. Keep the lock outside the
// selection-keyed components so closing or switching PRs cannot release it.
let evidenceCopyBusy = false;
const evidenceCopyListeners = new Set<() => void>();
const subscribeEvidenceCopy = (listener: () => void) => {
  evidenceCopyListeners.add(listener);
  return () => { evidenceCopyListeners.delete(listener); };
};
const getEvidenceCopyBusy = () => evidenceCopyBusy;
const setEvidenceCopyBusy = (busy: boolean) => {
  evidenceCopyBusy = busy;
  for (const listener of evidenceCopyListeners) listener();
};

function PrEvidenceCopy({ repository, number, result, loading, error }: {
  repository: string;
  number: number;
  result: GitHubResult<GitHubPR> | null;
  loading: boolean;
  error: GitHubFault | null;
}) {
  const [, refreshFreshness] = useState(0);
  const [feedback, setFeedback] = useState<{ text: string; message: string } | null>(null);
  const busy = useSyncExternalStore(subscribeEvidenceCopy, getEvidenceCopyBusy);
  const evidence = prReviewEvidence(repository, number, result, loading, error);
  const expiresAt = evidence.available ? evidence.expiresAt : null;
  useEffect(() => {
    if (expiresAt === null) return;
    const timer = setTimeout(() => refreshFreshness(n => n + 1), Math.min(2_147_483_647, Math.max(0, expiresAt - Date.now() + 1)));
    return () => clearTimeout(timer);
  }, [expiresAt]);
  const copy = async () => {
    if (getEvidenceCopyBusy()) return;
    // Recheck at click time: freshness can expire between the last render and click.
    const current = prReviewEvidence(repository, number, result, loading, error);
    if (!current.available) {
      refreshFreshness(n => n + 1);
      return;
    }
    setEvidenceCopyBusy(true);
    setFeedback(null);
    try {
      if (typeof navigator.clipboard?.writeText !== "function") throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(current.text);
      setFeedback({ text: current.text, message: "証跡をコピーしました。" });
    } catch {
      setFeedback({ text: current.text, message: "コピーできませんでした。ブラウザーのクリップボード設定を確認してください。" });
    } finally {
      // Do not unlock early on unmount or with a timeout: writeText is not abortable.
      setEvidenceCopyBusy(false);
    }
  };
  const message = !evidence.available ? evidence.reason : busy ? "コピー処理中… 完了するまでお待ちください。" :
    feedback?.text === evidence.text ? feedback.message : "取得済みのPR情報6項目をコピー";
  return <div className="pr-evidence-action">
    <button type="button" className="outline-button" disabled={!evidence.available} aria-disabled={busy || !evidence.available} onClick={copy}>
      <Icon name="copy" size={15} /> 証跡をコピー
    </button>
    <p className="micro-note" role="status">{message}</p>
  </div>;
}
function RemotePR({
  repo,
  number,
  onSelect,
  knownRuns,
  onRuns,
  onIndex,
  focus,
}: Props & { number: number }) {
  const [tab, setTab] = useState<"overview" | "comments" | "commits">(
    focus?.section === "comments"
      ? "comments"
      : focus?.section === "commits"
        ? "commits"
        : "overview",
  );
  const input = { repository: repo.fullName, number };
  const info = useGitHubResource<GitHubPR>("pull", input);
  const reviews = useGitHubResource<GitHubReview[]>(
    "reviews",
    input,
    !!info.result,
  );
  const comments = useGitHubResource<GitHubComment[]>(
    "comments",
    input,
    tab === "comments",
  );
  const lineComments = useGitHubResource<GitHubComment[]>(
    "reviewComments",
    input,
    tab === "comments",
  );
  const commits = useGitHubResource<GitHubCommit[]>(
    "prCommits",
    input,
    tab === "commits",
  );
  const p = info.result?.data;
  const state = p ? prEvidenceState(p) : null;
  const summary = reviewSummary(reviews.result?.data ?? [], p?.headSha ?? "");
  useEffect(() => {
    const items: GitHubSearchItem[] = [];
    if (p)
      items.push({
        key: `pr-${number}`,
        title: p.title,
        text: `${p.body} ${p.author} #${number} ${p.headRef}`,
        selection: { kind: "pr", id: number },
      });
    for (const r of reviews.result?.data ?? [])
      items.push({
        key: `review-${r.id}`,
        focus: { section: "overview" },
        title: `#${number} のレビュー · ${r.author}`,
        text: r.body,
        selection: { kind: "pr", id: number },
      });
    for (const c of [
      ...(comments.result?.data ?? []),
      ...(lineComments.result?.data ?? []),
    ])
      items.push({
        key: `comment-${c.id}`,
        focus: { section: "comments" },
        title: `#${number} のコメント · ${c.author}`,
        text: c.body,
        selection: { kind: "pr", id: number },
      });
    for (const c of commits.result?.data ?? [])
      items.push({
        key: `commit-${c.sha}`,
        title: c.title,
        text: `${c.message} ${c.sha} ${c.author}`,
        selection: { kind: "commit", id: c.sha },
      });
    if (items.length) onIndex(items);
  }, [
    p,
    number,
    reviews.result,
    comments.result,
    lineComments.result,
    commits.result,
    onIndex,
  ]);
  return (
    <>
      <DataState {...info} retry={info.reload} />
      <PrEvidenceCopy repository={repo.fullName} number={number} result={info.result} loading={info.loading} error={info.error} />
      {p && (
        <>
          <div className="detail-kicker">
            <span
              className={`pill ${state === "Merged" ? "purple" : state === "Open" ? "green" : "neutral"}`}
            >
              {state ?? "Unknown"}
            </span>
            <span>#{p.number}</span>
          </div>
          <h2>{p.title}</h2>
          <div className="author-line">
            <Avatar initials={p.author.slice(0, 2).toUpperCase()} />
            <div>
              <strong>{p.author}</strong>
              <span>{githubTime(p.updatedAt)} 更新</span>
            </div>
          </div>
          <div className="pr-branch-flow">
            <span className="mono">{p.headRef}</span>
            <Icon name="merge" size={15} />
            <span className="mono">{p.baseRef}</span>
          </div>
          <div className="github-detail-tabs">
            {(["overview", "comments", "commits"] as const).map((t) => (
              <button
                key={t}
                aria-pressed={tab === t}
                className={tab === t ? "active" : ""}
                onClick={() => setTab(t)}
              >
                {t === "overview"
                  ? "概要・レビュー"
                  : t === "comments"
                    ? "コメント"
                    : "コミット"}
              </button>
            ))}
          </div>
          {tab === "overview" && (
            <>
              <section className="detail-section">
                <h3>このPRについて</h3>
                <BodyText>{p.body || "説明はありません。"}</BodyText>
                <div className="label-list">
                  {p.labels.map((l) => (
                    <span key={l}>{l}</span>
                  ))}
                </div>
                {p.changedFiles !== undefined && (
                  <div className="pr-change-summary">
                    <span>{p.changedFiles}ファイル</span>
                    <span className="addition">+{p.additions}</span>
                    <span className="deletion">−{p.deletions}</span>
                  </div>
                )}
              </section>
              <section className="detail-section">
                <h3>レビューの流れ</h3>
                <DataState {...reviews} retry={reviews.reload} />
                {reviews.result && (
                  <>
                    <div className="github-review-summary">
                      <span>
                        承認 <strong>{summary.approved}</strong>
                      </span>
                      <span>
                        変更依頼 <strong>{summary.changes}</strong>
                      </span>
                    </div>
                    <p className="micro-note">
                      先端SHAへの承認 {summary.atHead}
                      件。取得済みレビューの集計です。マージ条件の充足は未判定です。
                    </p>
                    {reviews.result.data.map((r) => (
                      <article className="github-comment" key={r.id}>
                        <div>
                          <strong>{r.author}</strong>
                          <span>
                            {r.state === "APPROVED"
                              ? "承認"
                              : r.state === "CHANGES_REQUESTED"
                                ? "変更依頼"
                                : r.state === "DISMISSED"
                                  ? "取り消し"
                                  : r.state === "COMMENTED"
                                    ? "コメント"
                                    : r.state}
                          </span>
                        </div>
                        <small>
                          {githubTime(r.submittedAt)} ·{" "}
                          {r.commitSha.slice(0, 8)}
                        </small>
                        {r.body && <BodyText>{r.body}</BodyText>}
                      </article>
                    ))}
                    <More
                      next={reviews.result.nextPage}
                      loading={reviews.loading}
                      onMore={reviews.more}
                    />
                  </>
                )}
                {p.reviewers.length > 0 && (
                  <p className="micro-note">
                    レビュー依頼中：{p.reviewers.join("、")}
                  </p>
                )}
              </section>
              <button
                className="related-card"
                onClick={() => onSelect({ kind: "commit", id: p.headSha })}
              >
                <Icon name="commit" size={17} />
                <span>
                  <strong>このPRの先端を読む</strong>
                  <small>{p.headSha.slice(0, 12)}</small>
                </span>
                <Icon name="chevron" size={13} />
              </button>
              <RelatedRuns
                sha={p.headSha}
                runs={knownRuns}
                onSelect={onSelect}
                onRuns={() => onRuns(p.headSha)}
              />
            </>
          )}
          {tab === "comments" && (
            <>
              <section className="detail-section">
                <h3>会話コメント</h3>
                <DataState {...comments} retry={comments.reload} />
                {comments.result?.data.map((c) => (
                  <Comment key={c.id} comment={c} />
                ))}
                {comments.result?.data.length === 0 && (
                  <p className="micro-note">会話コメントはありません。</p>
                )}
                <More
                  next={comments.result?.nextPage}
                  loading={comments.loading}
                  onMore={comments.more}
                />
              </section>
              <section className="detail-section">
                <h3>コード上のコメント</h3>
                <DataState {...lineComments} retry={lineComments.reload} />
                {lineComments.result?.data.map((c) => (
                  <Comment key={c.id} comment={c} />
                ))}
                {lineComments.result?.data.length === 0 && (
                  <p className="micro-note">コード上のコメントはありません。</p>
                )}
                <More
                  next={lineComments.result?.nextPage}
                  loading={lineComments.loading}
                  onMore={lineComments.more}
                />
              </section>
            </>
          )}
          {tab === "commits" && (
            <section className="detail-section">
              <DataState {...commits} retry={commits.reload} />
              {commits.result?.data.map((c) => (
                <button
                  className="local-parent"
                  key={c.sha}
                  onClick={() => onSelect({ kind: "commit", id: c.sha })}
                >
                  <Icon name="commit" size={15} />
                  <span>
                    <small>
                      {c.sha.slice(0, 8)} · {c.author}
                    </small>
                    <strong>{c.title}</strong>
                  </span>
                  <Icon name="chevron" size={13} />
                </button>
              ))}
              <More
                next={commits.result?.nextPage}
                loading={commits.loading}
                onMore={commits.more}
              />
            </section>
          )}
        </>
      )}
    </>
  );
}
function Comment({ comment: c }: { comment: GitHubComment }) {
  return (
    <article className="github-comment">
      <div>
        <strong>{c.author}</strong>
        <span>{githubTime(c.createdAt)}</span>
      </div>
      {c.path && (
        <small>
          {c.path}
          {c.line ? `:${c.line}` : ""}
        </small>
      )}
      <BodyText>{c.body}</BodyText>
    </article>
  );
}
function RemoteRun({
  repo,
  runId,
  knownRuns,
  onSelect,
  onIndex,
  focus,
}: Props & { runId: number }) {
  const info = knownRuns.find((r) => r.id === runId);
  const jobs = useGitHubResource<GitHubJob[]>("jobs", {
    repository: repo.fullName,
    runId,
  });
  const [jobId, setJobId] = useState<number | null>(
    focus?.section === "log" ? (focus.jobId ?? null) : null,
  );
  const log = useGitHubResource<GitHubLog>(
    "log",
    { repository: repo.fullName, jobId },
    jobId !== null,
  );
  useEffect(() => {
    if (log.result)
      onIndex([
        {
          key: `log-${jobId}`,
          focus: { section: "log", jobId: jobId ?? undefined },
          title: `Actions #${runId} のログ`,
          text: log.result.data.text,
          selection: { kind: "run", id: runId },
        },
      ]);
  }, [log.result, jobId, runId, onIndex]);
  return (
    <>
      {info ? (
        <>
          <div className="detail-kicker">
            <span>
              {info.name} #{info.number}
            </span>
            <RunBadge status={info.status} conclusion={info.conclusion} />
          </div>
          <h2>{info.title}</h2>
          <p className="run-meta">
            {githubTime(info.updatedAt)} · {info.event}
          </p>
          <div className="connection">
            <Icon name="branch" size={15} />
            <span className="mono">{info.branch}</span>
          </div>
          <button
            className="related-card"
            onClick={() => onSelect({ kind: "commit", id: info.headSha })}
          >
            <Icon name="commit" size={17} />
            <span>
              <strong>実行のもとになった変更</strong>
              <small>{info.headSha.slice(0, 12)}</small>
            </span>
            <Icon name="chevron" size={13} />
          </button>
        </>
      ) : (
        <h2>Actions #{runId}</h2>
      )}
      <section className="detail-section">
        <h3>ジョブとステップ</h3>
        <DataState {...jobs} retry={jobs.reload} />
        {jobs.result?.data.map((job) => (
          <div
            className={`github-job ${jobId === job.id ? "selected" : ""}`}
            key={job.id}
          >
            <button
              aria-expanded={jobId === job.id}
              onClick={() => setJobId(jobId === job.id ? null : job.id)}
            >
              <strong>{job.name}</strong>
              <RunBadge status={job.status} conclusion={job.conclusion} />
              <Icon name="chevron" size={13} />
            </button>
            {jobId === job.id && (
              <div className="github-job-steps">
                {job.steps.map((s, i) => (
                  <div key={i}>
                    <span>{s.name}</span>
                    <RunBadge status={s.status} conclusion={s.conclusion} />
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
        {jobs.result?.data.length === 0 && (
          <p className="micro-note">取得できたジョブはありません。</p>
        )}
        <More
          next={jobs.result?.nextPage}
          loading={jobs.loading}
          onMore={jobs.more}
        />
      </section>
      {jobId !== null && (
        <section className="detail-section">
          <h3>選択したジョブのログ</h3>
          <DataState {...log} retry={log.reload} />
          {log.result && (
            <>
              <pre className="job-log github-log">
                {log.result.data.text || "ログ本文は空です。"}
              </pre>
              {log.result.data.truncated && (
                <p className="micro-note">
                  大きなログのため先頭256KBまで表示しています。
                </p>
              )}
            </>
          )}
        </section>
      )}
    </>
  );
}

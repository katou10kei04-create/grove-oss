import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Icon } from "./icons";
import { useDetailFocus } from "./explorer-focus";
import type { DetailFocusRequest } from "./explorer-focus";
import {
  branchName,
  commits,
  pullRequests,
  runs,
  searchAll,
  statusLabels,
} from "./model";
import type {
  Commit,
  PullRequest,
  Run,
  SearchResult,
  Selection,
  Status,
} from "./model";

export function Avatar({
  initials,
  small = false,
}: {
  initials: string;
  small?: boolean;
}) {
  return (
    <span
      className={`avatar avatar-${initials.toLowerCase()} ${small ? "avatar-small" : ""}`}
      aria-hidden="true"
    >
      {initials}
    </span>
  );
}
export function StatusMark({
  status,
  label = false,
}: {
  status: Status;
  label?: boolean;
}) {
  return (
    <span className={`status-mark ${status}`} aria-label={statusLabels[status]}>
      {status === "success" ? (
        <Icon name="check" size={13} />
      ) : status === "failure" ? (
        <Icon name="close" size={13} />
      ) : status === "running" ? (
        <span className="spinner" />
      ) : (
        <span className="queued-dot" />
      )}
      {label && <span>{statusLabels[status]}</span>}
    </span>
  );
}
export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div className="empty-state">
      <Icon name="search" size={28} />
      <p>{children}</p>
    </div>
  );
}

export function Modal({
  title,
  children,
  onClose,
  className = "",
  restoreFocus,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  className?: string;
  restoreFocus?: (previous: HTMLElement | null) => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  const restoreRef = useRef(restoreFocus);
  useEffect(() => {
    closeRef.current = onClose;
    restoreRef.current = restoreFocus;
  });
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const getFocusable = () =>
      [
        ...(panel.current?.querySelectorAll<HTMLElement>(
          'input, button, [href], select, [tabindex="0"]',
        ) ?? []),
      ].filter((el) => !el.hasAttribute("disabled"));
    (panel.current?.querySelector("input") ?? getFocusable()[0])?.focus();
    const keydown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closeRef.current();
      }
      if (e.key === "Tab") {
        const items = getFocusable();
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };
    document.addEventListener("keydown", keydown);
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", keydown);
      document.body.style.overflow = before;
      if (restoreRef.current) restoreRef.current(previous);
      else previous?.focus();
    };
  }, []);
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`modal ${className}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        ref={panel}
      >
        {children}
      </div>
    </div>
  );
}

export function SearchDialog({
  onClose,
  onSelect,
  onBranch,
  returnFocus,
}: {
  onClose: () => void;
  onSelect: (s: Selection, keyboard: boolean) => void;
  onBranch: (id: SearchResult["branch"], keyboard: boolean) => void;
  returnFocus: HTMLElement | null;
}) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const results = searchAll(query);
  const activation = useRef<boolean | null>(null);
  const choose = (r: SearchResult, keyboard: boolean) => {
    // Record the activation before unmounting the input/result. The detail
    // layout effect owns keyboard focus; Modal must not restore over it.
    activation.current = keyboard;
    if (r.selection) onSelect(r.selection, keyboard);
    else onBranch(r.branch, keyboard);
    onClose();
  };
  useEffect(() => {
    document
      .getElementById(`search-result-${active}`)
      ?.scrollIntoView({ block: "nearest" });
  }, [active]);
  return (
    <Modal
      title="ワークスペースを検索"
      onClose={onClose}
      className="search-modal"
      restoreFocus={(previous) => {
        if (activation.current === null) previous?.focus();
        else if (!activation.current)
          (returnFocus ?? previous)?.focus({ preventScroll: true });
      }}
    >
      <div className="search-input-wrap">
        <Icon name="search" size={22} />
        <input
          aria-label="コミット・PR・ブランチ・Actionsを検索"
          placeholder="コミット、PR、ブランチを検索…"
          value={query}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded="true"
          aria-controls="search-results"
          aria-activedescendant={
            results.length ? `search-result-${active}` : undefined
          }
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, results.length - 1));
            }
            if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            }
            if (e.key === "Enter" && results[active]) {
              e.preventDefault();
              choose(results[active], true);
            }
          }}
        />
        <button
          className="key-button"
          onClick={onClose}
          aria-label="検索を閉じる"
        >
          Esc
        </button>
      </div>
      <div
        className="search-results"
        id="search-results"
        role="listbox"
        aria-label="検索結果"
      >
        <div className="search-section-title">
          {query ? `${results.length}件の検索結果` : "すぐに開く"}
          <span>すべての情報を横断検索</span>
        </div>
        {results.length ? (
          results.map((r, i) => (
            <button
              role="option"
              aria-selected={active === i}
              id={`search-result-${i}`}
              className={`search-result ${active === i ? "active" : ""}`}
              key={r.key}
              onMouseMove={() => setActive(i)}
              onClick={(e) => choose(r, e.detail === 0)}
            >
              <span className={`result-icon result-${r.kind}`}>
                <Icon
                  name={
                    r.kind === "pr"
                      ? "pr"
                      : r.kind === "commit"
                        ? "commit"
                        : r.kind === "run"
                          ? "play"
                          : "branch"
                  }
                />
              </span>
              <span>
                <strong>{r.title}</strong>
                <small>{r.subtitle}</small>
              </span>
              <span className="result-type">
                {r.kind === "commit"
                  ? "コミット"
                  : r.kind === "pr"
                    ? "PR"
                    : r.kind === "branch"
                      ? "ブランチ"
                      : "Actions"}
              </span>
            </button>
          ))
        ) : (
          <EmptyState>
            「{query}」は見つかりませんでした。
            <br />
            別の言葉やPR番号を試してください。
          </EmptyState>
        )}
      </div>
      <div className="search-footer">
        <span>
          <kbd>↑</kbd>
          <kbd>↓</kbd> 選択
        </span>
        <span>
          <kbd>Enter</kbd> 開く
        </span>
        <span>タイトル・SHA・#番号・作成者</span>
      </div>
    </Modal>
  );
}

export function DetailPanel({
  selection,
  onSelect,
  onClose,
  onBranch,
  focusRequest,
}: {
  selection: Selection;
  onSelect: (s: Selection) => void;
  onClose: () => void;
  onBranch: (id: string) => void;
  focusRequest?: DetailFocusRequest;
}) {
  const panel = useDetailFocus(`${selection.kind}-${selection.id}`, focusRequest);
  const commit =
    selection.kind === "commit"
      ? commits.find((c) => c.id === selection.id)
      : undefined;
  const pr =
    selection.kind === "pr"
      ? pullRequests.find((p) => p.id === selection.id)
      : undefined;
  const run =
    selection.kind === "run"
      ? runs.find((r) => r.id === selection.id)
      : undefined;
  return (
    <aside
      ref={panel}
      tabIndex={-1}
      className="detail-panel"
      aria-label="選択した情報の詳細"
    >
      <div className="detail-top">
        <span>
          <Icon name={commit ? "commit" : pr ? "pr" : "play"} size={16} />
          {commit ? "コミットの詳細" : pr ? "Pull Request" : "実行の詳細"}
        </span>
        <button
          className="icon-button"
          onClick={onClose}
          aria-label="詳細を閉じる"
        >
          <Icon name="close" size={17} />
        </button>
      </div>
      <div className="detail-scroll" key={`${selection.kind}-${selection.id}`}>
        {commit && <CommitDetail commit={commit} onSelect={onSelect} />}{" "}
        {pr && <PRDetail pr={pr} onSelect={onSelect} onBranch={onBranch} />}{" "}
        {run && <RunDetail run={run} onSelect={onSelect} />}
      </div>
      <div className="detail-foot">
        <Icon name="info" size={14} /> ローカルのサンプルデータ
      </div>
    </aside>
  );
}

function CommitDetail({
  commit: c,
  onSelect,
}: {
  commit: Commit;
  onSelect: (s: Selection) => void;
}) {
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const run = runs.find((r) => r.commitId === c.id);
  const additions = c.files.reduce((sum, f) => sum + f.added, 0);
  const deletions = c.files.reduce((sum, f) => sum + f.removed, 0);
  return (
    <>
      <div className="detail-kicker">
        <span className="mono">{c.sha}</span>
        <button
          className="icon-button"
          aria-label="コミットSHAをコピー"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(c.sha);
              setCopied(true);
              setCopyFailed(false);
            } catch {
              setCopyFailed(true);
            }
          }}
        >
          <Icon name={copied ? "check" : "copy"} size={14} />
        </button>
        {copied && (
          <span className="copied" role="status">
            コピー済み
          </span>
        )}
        {copyFailed && <span role="status">コピーできませんでした</span>}
      </div>
      <h2>{c.title}</h2>
      <div className="author-line">
        <Avatar initials={c.initials} />
        <div>
          <strong>{c.author}</strong>
          <span>
            {c.date.replaceAll("-", "/")} · {c.time}
          </span>
        </div>
      </div>
      <div className="detail-section">
        <h3>この変更のあらすじ</h3>
        <p className="summary-copy">{c.description}</p>
      </div>
      <div className="detail-section">
        <h3>
          変更したファイル <span>{c.files.length}</span>
        </h3>
        <div className="diff-summary">
          <span className="addition">+{additions}</span>
          <span className="deletion">−{deletions}</span>
          <span className="diff-bars">
            <i />
            <i />
            <i />
            <i />
            <i />
          </span>
        </div>
        <div className="file-list">
          {c.files.map((f) => (
            <div className="file-row" key={f.name}>
              <Icon name="file" size={15} />
              <span title={f.name}>{f.name}</span>
              <small className="addition">+{f.added}</small>
              <small className="deletion">−{f.removed}</small>
            </div>
          ))}
        </div>
        <p className="micro-note">ファイル名と変更行数のプレビュー</p>
      </div>
      <div className="detail-section">
        <h3>つながり</h3>
        <div className="connection">
          <Icon name="branch" size={16} />
          <span className="mono">{branchName(c.branch)}</span>
        </div>
        {c.parents.map((id) => {
          const parent = commits.find((p) => p.id === id)!;
          return (
            <button
              className="connection link-row"
              key={id}
              onClick={() => onSelect({ kind: "commit", id })}
            >
              <Icon name="commit" size={16} />
              <span>
                親コミット <code>{parent.sha}</code>
              </span>
              <Icon name="chevron" size={14} />
            </button>
          );
        })}
        {c.pr && (
          <button
            className="related-card"
            onClick={() => onSelect({ kind: "pr", id: c.pr! })}
          >
            <Icon name="pr" size={18} />
            <span>
              <strong>Pull Request #{c.pr}</strong>
              <small>{pullRequests.find((p) => p.id === c.pr)?.title}</small>
            </span>
            <Icon name="chevron" size={14} />
          </button>
        )}
      </div>
      <div className="detail-section">
        <h3>チェック</h3>
        {run ? (
          <button
            className="check-link"
            onClick={() => onSelect({ kind: "run", id: run.id })}
          >
            <StatusMark status={run.status} label />
            <span>CI #{run.id}</span>
            <Icon name="chevron" size={14} />
          </button>
        ) : (
          <div className="check-link">
            {c.status && <StatusMark status={c.status} label />}
            <span>コミット時のチェック</span>
          </div>
        )}
      </div>
    </>
  );
}

function PRDetail({
  pr,
  onSelect,
  onBranch,
}: {
  pr: PullRequest;
  onSelect: (s: Selection) => void;
  onBranch: (id: string) => void;
}) {
  const run = runs.find((r) => r.pr === pr.id);
  const branchCommits = commits.filter(
    (c) => c.pr === pr.id && c.branch !== "main",
  );
  return (
    <>
      <div className="detail-kicker">
        <span
          className={`pill ${pr.state === "merged" ? "purple" : pr.state === "draft" ? "neutral" : "green"}`}
        >
          <Icon name={pr.state === "merged" ? "merge" : "pr"} size={13} />
          {pr.state === "merged"
            ? "Merged"
            : pr.state === "draft"
              ? "Draft"
              : "Open"}
        </span>
        <span>#{pr.id}</span>
      </div>
      <h2>{pr.title}</h2>
      <div className="author-line">
        <Avatar initials={pr.initials} />
        <div>
          <strong>{pr.author}</strong>
          <span>
            {pr.updatedDays === 0 ? "今日更新" : `${pr.updatedDays}日前に更新`}
          </span>
        </div>
      </div>
      {pr.state === "open" && pr.updatedDays >= 3 && (
        <div className="stale-notice">
          <Icon name="clock" size={17} />
          <div>
            <strong>{pr.updatedDays}日間、更新がありません</strong>
            <p>{pr.reason}。次の一歩を確認しましょう。</p>
          </div>
        </div>
      )}
      <div className="detail-section">
        <h3>このPRについて</h3>
        <p className="summary-copy">{pr.summary}</p>
        <div className="label-list">
          {pr.labels.map((label) => (
            <span key={label}>{label}</span>
          ))}
        </div>
      </div>
      <div className="detail-section">
        <h3>変更の流れ</h3>
        <div className="pr-branch-flow">
          <span className="mono">{branchName(pr.branch)}</span>
          <Icon name="merge" size={16} />
          <span className="mono">main</span>
        </div>
        <div className="pr-change-summary">
          <span>{pr.files}ファイル</span>
          <span className="addition">+{pr.additions}</span>
          <span className="deletion">−{pr.deletions}</span>
        </div>
        {branchCommits.length > 0 && (
          <button
            className="outline-button wide"
            onClick={() => onBranch(pr.branch)}
          >
            <Icon name="flow" size={16} />
            履歴の中で見る
          </button>
        )}
        {!branchCommits.length && (
          <p className="micro-note">
            このブランチの履歴はサンプルに含まれていません。
          </p>
        )}
      </div>
      <div className="detail-section">
        <h3>レビューとチェック</h3>
        <div className="reviewers">
          <span>レビュー担当</span>
          <div>
            {pr.reviewers.length ? (
              pr.reviewers.map((r) => <Avatar key={r} initials={r} small />)
            ) : (
              <span>未設定</span>
            )}
          </div>
        </div>
        <div className="check-link">
          <StatusMark status={pr.status} label />
          <span>{pr.checks} / 3 チェック完了</span>
        </div>
        {run && (
          <button
            className="text-button"
            onClick={() => onSelect({ kind: "run", id: run.id })}
          >
            Actions #{run.id} の詳細を見る
            <Icon name="chevron" size={14} />
          </button>
        )}
      </div>
      <div className="detail-section">
        <h3>最近のやりとり</h3>
        <div className="activity-list">
          {pr.activities.map((a, i) => (
            <div className="activity-item" key={i}>
              <span className="activity-point" />
              <div>
                <strong>{a.person}</strong>
                <span>{a.when}</span>
                <p>{a.text}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

function RunDetail({
  run,
  onSelect,
}: {
  run: Run;
  onSelect: (s: Selection) => void;
}) {
  const [expanded, setExpanded] = useState(
    run.jobs.findIndex((j) => j.status === "failure" || j.status === "running"),
  );
  return (
    <>
      <div className="detail-kicker">
        <span className="mono">
          {run.workflow} #{run.id}
        </span>
        <StatusMark status={run.status} label />
      </div>
      <h2>{run.title}</h2>
      <p className="run-meta">
        {run.time} · {run.duration}
      </p>
      <div className="stale-notice neutral-notice">
        <Icon name="info" size={17} />
        <p>実行状態とログは固定のサンプルです。</p>
      </div>
      <div className="detail-section">
        <h3>ワークフロー</h3>
        <div className="job-list">
          {run.jobs.map((job, i) => (
            <div
              className={`job ${expanded === i ? "expanded" : ""}`}
              key={job.name}
            >
              <button
                aria-expanded={expanded === i}
                onClick={() => setExpanded(expanded === i ? -1 : i)}
              >
                <StatusMark status={job.status} />
                <strong>{job.name}</strong>
                <span>{job.duration}</span>
                <Icon name="chevron" size={14} />
              </button>
              {expanded === i && <pre className="job-log">{job.log}</pre>}
            </div>
          ))}
        </div>
      </div>
      <div className="detail-section">
        <h3>実行のきっかけ</h3>
        <div className="connection">
          <Icon name="branch" size={16} />
          <span className="mono">{run.branch}</span>
        </div>
        {run.commitId && (
          <button
            className="connection link-row"
            onClick={() => onSelect({ kind: "commit", id: run.commitId! })}
          >
            <Icon name="commit" size={16} />
            <code>{run.sha}</code>
            <Icon name="chevron" size={14} />
          </button>
        )}
        {run.pr && (
          <button
            className="related-card"
            onClick={() => onSelect({ kind: "pr", id: run.pr! })}
          >
            <Icon name="pr" size={18} />
            <span>
              <strong>Pull Request #{run.pr}</strong>
              <small>{pullRequests.find((p) => p.id === run.pr)?.title}</small>
            </span>
            <Icon name="chevron" size={14} />
          </button>
        )}
      </div>
    </>
  );
}

import { useEffect, useRef, useState } from "react";
import { Avatar, Modal } from "./components";
import History from "./History";
import { useDetailFocus, useMobileMenuFocus } from "./explorer-focus";
import { Icon } from "./icons";
import type { Commit, Selection } from "./model";
import type {
  GitCommitFiles,
  GitPatch,
  LocalRepository as Repository,
} from "./git-types";

class GitClientError extends Error {
  code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
  }
}

export async function gitRequest<T>(
  route: string,
  input: object,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(`/api/git/${route}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Grove-Request": "1" },
    body: JSON.stringify(input),
    signal,
  });
  const result = await response.json().catch(() => ({
    error:
      "ローカルGitサーバーに接続できません。npm run dev で起動してください。",
  }));
  if (!response.ok)
    throw new GitClientError(
      result.error ?? "Gitの情報を読み取れませんでした。",
      result.code,
    );
  return result;
}

export function RepositoryDialog({
  onClose,
  onOpen,
}: {
  onClose: () => void;
  onOpen: (r: Repository) => void;
}) {
  const [path, setPath] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const open = async (useDefault = false) => {
    controller.current?.abort();
    const request = new AbortController();
    controller.current = request;
    setLoading(true);
    setError("");
    try {
      const repo = await gitRequest<Repository>(
        "open",
        { path: useDefault ? "" : path },
        request.signal,
      );
      if (!request.signal.aborted) onOpen(repo);
    } catch (error) {
      if (!request.signal.aborted)
        setError(
          error instanceof Error ? error.message : "接続できませんでした。",
        );
    } finally {
      if (!request.signal.aborted) setLoading(false);
    }
  };
  return (
    <Modal title="ローカルGitを開く" onClose={onClose} className="repo-dialog">
      <div className="repo-dialog-heading">
        <span className="repo-dialog-icon">
          <Icon name="repo" size={25} />
        </span>
        <button
          className="icon-button"
          onClick={onClose}
          aria-label="接続画面を閉じる"
        >
          <Icon name="close" />
        </button>
      </div>
      <span className="eyebrow">YOUR REPOSITORY, YOUR STORY</span>
      <h2>
        手元の開発を、
        <br />
        ひとつの景色に。
      </h2>
      <p>
        このPC上のGitリポジトリを読み取り、実際の分岐やコミットを探索します。
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (path.trim()) void open();
        }}
      >
        <label htmlFor="repository-path">リポジトリのフォルダ</label>
        <input
          id="repository-path"
          value={path}
          onChange={(e) => setPath(e.target.value)}
          placeholder="例：C:\projects\my-repository"
          autoComplete="off"
          spellCheck={false}
          disabled={loading}
        />
        <p className="repo-path-hint">
          エクスプローラーのアドレスバーからパスをコピーできます。
        </p>
        {error && (
          <p className="repo-error" role="alert">
            {error}
          </p>
        )}
        <button
          className="primary-button"
          type="submit"
          disabled={loading || !path.trim()}
        >
          <Icon name={loading ? "clock" : "repo"} size={17} />
          {loading ? "履歴を読み込んでいます…" : "このリポジトリを開く"}
        </button>
      </form>
      {import.meta.env.MODE !== "distribution" && <>
      <div className="repo-dialog-divider">
        <span />
        または
        <span />
      </div>
      <button
        className="outline-button wide"
        disabled={loading}
        onClick={() => void open(true)}
      >
        <Icon name="flow" size={17} />
        このgroveのリポジトリを開く
      </button>
      </>}
      <p className="repo-readonly">
        <Icon name="lock" size={14} />
        読み取り専用 · このPC内で処理 · GitHub接続なし
      </p>
    </Modal>
  );
}

export function LocalWorkspace({
  initial,
  onDemo,
  onChangeRepository,
  onGitHub,
  focusSha,
}: {
  initial: Repository;
  onDemo: () => void;
  onChangeRepository: () => void;
  onGitHub: (repo: Repository) => void;
  focusSha?: string;
}) {
  const [repo, setRepo] = useState(initial);
  const [branch, setBranch] = useState("all");
  const [selection, setSelection] = useState<Selection | null>(null);
  const [quiet, setQuiet] = useState(true);
  const [story, setStory] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [mobileNav, setMobileNav] = useState(false);
  const mobileFocus = useMobileMenuFocus(mobileNav);
  const [query, setQuery] = useState("");
  const request = useRef<AbortController | null>(null);
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    setRepo(initial);
    setBranch("all");
    setSelection(
      focusSha && initial.commits.some((c) => c.id === focusSha)
        ? { kind: "commit", id: focusSha }
        : null,
    );
    setQuery("");
  }, [initial, focusSha]);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (document.querySelector('[role="dialog"]')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        search.current?.focus();
      }
      if (e.key === "Escape") {
        setSelection(null);
        setQuery("");
        setMobileNav(false);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const reload = async (limit = repo.limit) => {
    request.current?.abort();
    const current = new AbortController();
    request.current = current;
    setLoading(true);
    setError("");
    try {
      const updated = await gitRequest<Repository>(
        "open",
        { repositoryId: repo.id, path: repo.path, limit },
        current.signal,
      );
      if (!current.signal.aborted) {
        setRepo(updated);
        if (branch !== "all" && !updated.branches.some((b) => b.id === branch))
          setBranch("all");
        if (selection && !updated.commits.some((c) => c.id === selection.id))
          setSelection(null);
      }
    } catch (error) {
      if (!current.signal.aborted)
        setError(
          error instanceof Error ? error.message : "更新できませんでした。",
        );
    } finally {
      if (!current.signal.aborted) setLoading(false);
    }
  };
  const chooseBranch = (id: string) => {
    setBranch(id);
    const tip = repo.branches.find((b) => b.id === id)?.tip;
    setSelection(
      tip && repo.commits.some((c) => c.id === tip)
        ? { kind: "commit", id: tip }
        : null,
    );
    setMobileNav(false);
  };
  const selected =
    selection?.kind === "commit"
      ? repo.commits.find((c) => c.id === selection.id)
      : undefined;
  const term = query.trim().toLocaleLowerCase();
  const results = term
    ? repo.commits
        .filter((c) =>
          `${c.title} ${c.description} ${c.author} ${c.id}`
            .toLocaleLowerCase()
            .includes(term),
        )
        .slice(0, 20)
    : [];
  const select = (id: string) => {
    setSelection({ kind: "commit", id });
    setBranch("all");
    setQuery("");
  };
  return (
    <div className={`app-shell local-workspace ${quiet ? "quiet-mode" : ""}`}>
      <a className="skip-link" href="#local-main">
        メインコンテンツへ
      </a>
      {mobileNav && (
        <button
          className="sidebar-overlay"
          onClick={() => setMobileNav(false)}
          aria-label="ナビゲーションを閉じる"
        />
      )}
      <aside
        ref={mobileFocus.menu}
        id="local-navigation"
        className={`sidebar ${mobileNav ? "mobile-open" : ""}`}
        aria-label="ローカルリポジトリのナビゲーション"
      >
        <div className="brand">
          <img src="/grove.svg" alt="" />
          <span>
            grove<span className="brand-period">.</span>
          </span>
          <span className="prototype-badge">local</span>
        </div>
        <button
          className="workspace local-repo-switch"
          onClick={onChangeRepository}
        >
          <span className="workspace-avatar">
            <Icon name="repo" size={19} />
          </span>
          <div>
            <strong>{repo.name}</strong>
            <span>リポジトリを切り替える</span>
          </div>
          <Icon name="chevron" size={13} />
        </button>
        <div className="nav-label">ローカルワークスペース</div>
        <button
          className="nav-item active"
          onClick={() => {
            setBranch("all");
            setMobileNav(false);
          }}
        >
          <Icon name="flow" />
          <span>開発の流れ</span>
        </button>
        <div className="local-github-note">
          <Icon name="info" size={15} />
          <span>
            PR・Actionsは
            <br />
            GitHub連携後に表示
          </span>
        </div>
        <div className="sidebar-separator" />
        <div className="nav-label branches-heading">
          ブランチ<span>{repo.branches.length}</span>
        </div>
        <button
          className={`branch-nav all-branches ${branch === "all" ? "active" : ""}`}
          onClick={() => chooseBranch("all")}
        >
          <Icon name="flow" size={16} />
          すべての流れ
        </button>
        <div className="local-branches">
          {repo.branches.map((b) => (
            <button
              className={`branch-nav ${branch === b.id ? "active" : ""}`}
              key={b.id}
              onClick={() => chooseBranch(b.id)}
              title={`${b.name} · ${b.state}${repo.commits.some((c) => c.id === b.tip) ? "" : " · 先端が読み込み範囲外です。さらに履歴を読み込んでください。"}`}
              disabled={!repo.commits.some((c) => c.id === b.tip)}
            >
              <span
                className="branch-color"
                style={{ backgroundColor: b.color }}
              />
              <span>{b.name}</span>
              {b.state === "現在のブランチ" && (
                <span className="default-tag">HEAD</span>
              )}
            </button>
          ))}
          {!repo.branches.length && (
            <p className="micro-note">ブランチはまだありません。</p>
          )}
        </div>
        <div className="sidebar-bottom">
          <div className="local-note">
            <span className="local-note-icon">
              <Icon name="lock" size={18} />
            </span>
            <strong>読むことに、集中。</strong>
            <p>
              ファイルやブランチを
              <br />
              変更する操作はありません。
            </p>
          </div>
          <button className="help-button" onClick={onDemo}>
            <Icon name="eye" size={17} />
            サンプルの世界に戻る
          </button>
          <div className="sidebar-profile">
            <Icon name="repo" size={18} />
            <div>
              <strong>ローカルGit · 読み取り専用</strong>
              <span>
                {new Date(repo.loadedAt).toLocaleTimeString("ja-JP", {
                  hour: "2-digit",
                  minute: "2-digit",
                })}{" "}
                に読み取り
              </span>
            </div>
          </div>
        </div>
      </aside>
      <div className="workspace-main">
        <header className="topbar">
          <div className="breadcrumbs">
            <button
              className="icon-button mobile-menu"
              ref={mobileFocus.button}
              aria-controls="local-navigation"
              aria-expanded={mobileNav}
              onClick={() => setMobileNav(true)}
              aria-label="ナビゲーションを開く"
            >
              <Icon name="list" />
            </button>
            <Icon name="repo" size={17} />
            <span>Local</span>
            <span className="breadcrumb-slash">/</span>
            <strong>{repo.name}</strong>
          </div>
          <div className="topbar-right">
            <button
              className="outline-button"
              aria-label="GitHub連携を開く"
              onClick={() => onGitHub(repo)}
            >
              <Icon name="pr" size={16} />
              <span>GitHub</span>
            </button>
            <button
              className="outline-button"
              aria-label="フォルダを開く"
              onClick={onChangeRepository}
            >
              <Icon name="repo" size={15} />
              <span>フォルダを開く</span>
            </button>
            <span className="local-source-badge">
              <Icon name="lock" size={12} />
              実データ・読み取り専用
            </span>
          </div>
        </header>
        <main id="local-main" tabIndex={-1}>
          <div className="page-heading">
            <div>
              <div className="eyebrow">YOUR LOCAL DEVELOPMENT, CONNECTED.</div>
              <h1>
                開発の流れ
                <span className="heading-mark">
                  <Icon name="flow" size={29} />
                </span>
              </h1>
              <p className="repository-location" title={repo.path}>
                {repo.path}
              </p>
            </div>
            <button
              className="outline-button"
              onClick={() => void reload()}
              disabled={loading}
            >
              <Icon name="clock" size={15} />
              {loading ? "読み取り中…" : "最新の履歴を読む"}
            </button>
          </div>
          <div className="local-context">
            <span>
              <Icon name="branch" size={15} />
              {repo.currentBranch ??
                (repo.head ? "Detached HEAD" : "コミット前")}
            </span>
            <span>
              {repo.commits.length}
              {repo.hasMore ? "+" : ""} コミット
            </span>
            <span>{repo.branches.length} ブランチ</span>
            <span className="local-context-note">コミット済みの履歴を表示</span>
          </div>
          <div className="local-search-bar">
            <div className="local-search-field">
              <Icon name="search" size={17} />
              <input
                ref={search}
                aria-label="ローカル履歴を検索"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="メッセージ、作成者、SHAから探す"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && results[0]) select(results[0].id);
                }}
              />
              <kbd>Ctrl K</kbd>
              {query && (
                <button
                  className="icon-button"
                  onClick={() => setQuery("")}
                  aria-label="検索をクリア"
                >
                  <Icon name="close" size={14} />
                </button>
              )}
            </div>
            <button
              className="density-button"
              onClick={() => setQuiet(!quiet)}
              aria-pressed={quiet}
              aria-label={
                quiet
                  ? "情報量：要点のみ。標準に切り替える"
                  : "情報量：標準。要点のみに切り替える"
              }
            >
              <Icon name="sliders" size={15} />
              <span>情報量：{quiet ? "要点のみ" : "標準"}</span>
            </button>
          </div>
          {term && (
            <section
              className="local-search-results"
              aria-label="ローカル履歴の検索結果"
            >
              <span>
                {results.length
                  ? `${results.length}件${results.length === 20 ? "まで" : ""}の検索結果`
                  : "該当するコミットはありません。読み込み済みの履歴が検索対象です。"}
              </span>
              {results.map((c) => (
                <button key={c.id} onClick={() => select(c.id)}>
                  <Icon name="commit" size={17} />
                  <span>
                    <strong>{c.title}</strong>
                    <small>
                      {c.author} · {c.sha}
                    </small>
                  </span>
                  <Icon name="chevron" size={14} />
                </button>
              ))}
            </section>
          )}
          {error && (
            <div className="repo-error local-error" role="alert">
              {error}
            </div>
          )}
          <div className={`explorer-layout ${selected ? "has-detail" : ""}`}>
            <History
              branch={branch}
              setBranch={chooseBranch}
              selection={selection}
              onSelect={setSelection}
              quiet={quiet}
              story={story}
              setStory={setStory}
              data={repo}
            />
            {selected && (
              <LocalCommitDetail
                key={`${repo.id}-${selected.id}`}
                repo={repo}
                commit={selected}
                onClose={() => setSelection(null)}
                onSelect={select}
              />
            )}
          </div>
          <div className="local-history-footer">
            {repo.hasMore && repo.limit < 1000 ? (
              <button
                className="outline-button"
                disabled={loading}
                onClick={() => void reload(Math.min(1000, repo.limit + 200))}
              >
                {loading ? "履歴を読み込み中…" : "さらに200件の履歴を読む"}
              </button>
            ) : repo.hasMore ? (
              <span>このプロトタイプでは最新1,000件まで表示します。</span>
            ) : (
              <span>読み取れるコミット履歴を表示しています。</span>
            )}
            <span>自動更新なし · 未コミットの変更は含みません</span>
          </div>
          <footer className="page-footer">
            <span className="footer-brand">
              <Icon name="flow" size={14} />
              grove
            </span>
            <span>あなたの開発の流れを、ひとつの景色に。</span>
            <span>LOCAL GIT · READ ONLY</span>
          </footer>
        </main>
      </div>
    </div>
  );
}

function LocalCommitDetail({
  repo,
  commit: c,
  onClose,
  onSelect,
}: {
  repo: Repository;
  commit: Commit;
  onClose: () => void;
  onSelect: (id: string) => void;
}) {
  const [files, setFiles] = useState<GitCommitFiles | null>(null);
  const [error, setError] = useState("");
  const [selectedFile, setSelectedFile] = useState("");
  const [patch, setPatch] = useState<GitPatch | null>(null);
  const [patchError, setPatchError] = useState("");
  const [patchTooLarge, setPatchTooLarge] = useState(false);
  const [patchAttempt, setPatchAttempt] = useState(0);
  const panel = useDetailFocus(`${repo.id}-${c.id}`);
  useEffect(() => {
    const controller = new AbortController();
    void gitRequest<GitCommitFiles>(
      "files",
      { repositoryId: repo.id, sha: c.id },
      controller.signal,
    )
      .then((result) => {
        if (!controller.signal.aborted) setFiles(result);
      })
      .catch((error) => {
        if (!controller.signal.aborted) setError(error.message);
      });
    return () => controller.abort();
  }, [repo.id, c.id]);
  useEffect(() => {
    if (!selectedFile) return;
    const controller = new AbortController();
    void gitRequest<GitPatch>(
      "patch",
      { repositoryId: repo.id, sha: c.id, file: selectedFile },
      controller.signal,
    )
      .then((result) => {
        if (!controller.signal.aborted) setPatch(result);
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setPatchError(error.message);
          setPatchTooLarge(
            error instanceof GitClientError && error.code === "DIFF_TOO_LARGE",
          );
        }
      });
    return () => controller.abort();
  }, [selectedFile, repo.id, c.id, patchAttempt]);
  const tips = repo.branches.filter((b) => b.tip === c.id);
  return (
    <aside
      className="detail-panel local-detail"
      ref={panel}
      tabIndex={-1}
      aria-label="ローカルコミットの詳細"
    >
      <div className="detail-top">
        <span>
          <Icon name="commit" size={16} />
          コミットの詳細
        </span>
        <button
          className="icon-button"
          onClick={onClose}
          aria-label="詳細を閉じる"
        >
          <Icon name="close" size={17} />
        </button>
      </div>
      <div className="detail-scroll">
        <div className="detail-kicker">
          <span className="mono">{c.sha}</span>
          {repo.head === c.id && <span className="pill green">HEAD</span>}
          {c.parents.length > 1 && (
            <span className="pill neutral">
              <Icon name="merge" size={12} />
              合流
            </span>
          )}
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
        <section className="detail-section">
          <h3>コミットメッセージ</h3>
          <p className="summary-copy local-message">{c.description}</p>
        </section>
        {tips.length > 0 && (
          <section className="detail-section">
            <h3>このコミットを指すブランチ</h3>
            {tips.map((b) => (
              <div className="connection" key={b.id}>
                <Icon name="branch" size={15} />
                <span className="mono">{b.name}</span>
              </div>
            ))}
          </section>
        )}
        <section className="detail-section">
          <h3>
            {c.parents.length > 1 ? "合流した、ふたつの流れ" : "この変更の前に"}
          </h3>
          {!c.parents.length && (
            <p className="micro-note">この履歴の最初のコミットです。</p>
          )}
          {c.parents.map((id, i) => {
            const parent = repo.commits.find((p) => p.id === id);
            return (
              <button
                className="local-parent"
                key={id}
                disabled={!parent}
                onClick={() => onSelect(id)}
              >
                <Icon name="commit" size={16} />
                <span>
                  <small>
                    {c.parents.length > 1
                      ? i === 0
                        ? "合流先のひとつ前"
                        : "取り込んだ変更の先端"
                      : "親コミット"}{" "}
                    · {id.slice(0, 8)}
                  </small>
                  <strong>{parent?.title ?? "読み込み範囲外のコミット"}</strong>
                </span>
                {parent && <Icon name="chevron" size={13} />}
              </button>
            );
          })}
        </section>
        <section className="detail-section">
          <h3>
            変更したファイル{" "}
            {files && (
              <span>
                {files.files.length}
                {files.truncated ? "+" : ""}
              </span>
            )}
          </h3>
          {c.parents.length > 1 && (
            <p className="micro-note">
              合流先（最初の親）との差分を表示します。
            </p>
          )}
          {error ? (
            <p className="repo-error" role="alert">
              {error}
            </p>
          ) : !files ? (
            <p className="micro-note" role="status">
              変更ファイルを読み込み中…
            </p>
          ) : (
            <>
              <div className="diff-summary">
                <span className="addition">
                  +{files.files.reduce((sum, f) => sum + (f.added ?? 0), 0)}
                </span>
                <span className="deletion">
                  −{files.files.reduce((sum, f) => sum + (f.removed ?? 0), 0)}
                </span>
              </div>
              <div className="file-list">
                {files.files.map((f) => (
                  <button
                    className={`file-row local-file ${selectedFile === f.name ? "active" : ""}`}
                    key={f.name}
                    title={f.name}
                    onClick={() => {
                      if (selectedFile === f.name) return;
                      setSelectedFile(f.name);
                      setPatch(null);
                      setPatchError("");
                      setPatchTooLarge(false);
                    }}
                  >
                    <Icon name="file" size={15} />
                    <span>{f.name}</span>
                    {f.added === null ? (
                      <small>binary</small>
                    ) : (
                      <>
                        <small className="addition">+{f.added}</small>
                        <small className="deletion">−{f.removed}</small>
                      </>
                    )}
                  </button>
                ))}
              </div>
              {!files.files.length && (
                <p className="micro-note">ファイルの差分はありません。</p>
              )}
              {files.truncated && (
                <p className="micro-note">
                  変更ファイルを500件まで表示しています。
                </p>
              )}
              <p className="micro-note">
                ファイルを選ぶと、変更内容を確認できます。
              </p>
            </>
          )}
        </section>
        {selectedFile && (
          <section className="detail-section patch-section">
            <h3>変更内容</h3>
            <p className="patch-filename">{selectedFile}</p>
            {patchError ? (
              <>
                <p className="repo-error" role="alert">
                  {patchError}
                </p>
                {!patchTooLarge && (
                  <button
                    className="outline-button"
                    onClick={() => {
                      setPatch(null);
                      setPatchError("");
                      setPatchAttempt((attempt) => attempt + 1);
                    }}
                  >
                    差分を再取得
                  </button>
                )}
              </>
            ) : patch ? (
              <>
                <pre className="git-patch">
                  {patch.patch
                    ? patch.patch.split("\n").map((line, i) => (
                        <span
                          key={i}
                          className={
                            line.startsWith("+")
                              ? "patch-add"
                              : line.startsWith("-")
                                ? "patch-remove"
                                : line.startsWith("@@")
                                  ? "patch-hunk"
                                  : ""
                          }
                        >
                          {line}
                          {"\n"}
                        </span>
                      ))
                    : "表示できる差分はありません。"}
                </pre>
                {patch.truncated && (
                  <p className="micro-note">
                    大きな差分のため先頭部分のみ表示しています。
                  </p>
                )}
              </>
            ) : (
              <p className="micro-note" role="status">
                差分を読み込み中…
              </p>
            )}
          </section>
        )}
      </div>
      <div className="detail-foot">
        <Icon name="lock" size={14} />
        実際のGit履歴 · 読み取り専用
      </div>
    </aside>
  );
}

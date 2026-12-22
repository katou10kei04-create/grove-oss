import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Selection, View } from "./model.ts";
import type { LocalRepository } from "./git-types.ts";
import type {
  GitHubAuth,
  GitHubBranch,
  GitHubCommit,
  GitHubPR,
  GitHubRepo,
  GitHubResult,
  GitHubRun,
  Installation,
} from "./github-types.ts";
import { githubRequest, unique, useGitHubResource } from "./github-client.ts";
import { githubGraph } from "./github-model.ts";
import { DataState, More, RunBadge, githubTime } from "./github-ui.tsx";
import GitHubDetails from "./GitHubDetails.tsx";
import type { GitHubSearchItem } from "./GitHubDetails.tsx";
import History from "./History.tsx";
import { useMobileMenuFocus } from "./explorer-focus.ts";
import { Avatar } from "./components.tsx";
import { Icon } from "./icons.tsx";

export default function GitHubWorkspace({
  onBack,
  local,
  onLocalCommit,
}: {
  onBack: () => void;
  local: LocalRepository | null;
  onLocalCommit: (sha: string) => void;
}) {
  const [auth, setAuth] = useState<GitHubAuth | null>(null),
    [authError, setAuthError] = useState(""),
    [authBusy, setAuthBusy] = useState(false),
    [scenario, setScenario] = useState("success");
  const [installation, setInstallation] = useState<number | null>(null),
    [repo, setRepo] = useState<GitHubRepo | null>(null),
    [repoBusy, setRepoBusy] = useState(false),
    [repoError, setRepoError] = useState("");
  const [repositoryState, setRepositoryState] =
    useState<GitHubResult<GitHubRepo> | null>(null);
  const [view, setView] = useState<View>("history"),
    [selection, setSelection] = useState<Selection | null>(null),
    [refName, setRefName] = useState(""),
    [runSha, setRunSha] = useState(""),
    [quiet, setQuiet] = useState(true),
    [story, setStory] = useState(false),
    [mobileNav, setMobileNav] = useState(false),
    [linked, setLinked] = useState(false);
  const [detailFocus, setDetailFocus] = useState<GitHubSearchItem["focus"]>();
  const [focusEpoch, setFocusEpoch] = useState(0);
  const mobileFocus = useMobileMenuFocus(mobileNav);
  const [query, setQuery] = useState(""),
    [filter, setFilter] = useState("all"),
    [runFilter, setRunFilter] = useState("all");
  const [knownPRs, setKnownPRs] = useState<GitHubPR[]>([]),
    [knownRuns, setKnownRuns] = useState<GitHubRun[]>([]),
    [searchIndex, setSearchIndex] = useState<GitHubSearchItem[]>([]);
  const search = useRef<HTMLInputElement>(null),
    opening = useRef<AbortController | null>(null),
    latestAuth = useRef(auth);
  const active = auth?.phase === "connected";
  useEffect(() => {
    const expired = () => {
      setAuth((a) =>
        a
          ? {
              ...a,
              phase: "expired",
              message: "認証が無効になりました。再接続してください。",
            }
          : a,
      );
      setRepo(null);
      setSearchIndex([]);
      setKnownPRs([]);
      setKnownRuns([]);
    };
    window.addEventListener("grove:github-auth-expired", expired);
    return () =>
      window.removeEventListener("grove:github-auth-expired", expired);
  }, []);
  const repoInput = { repository: repo?.fullName ?? "" };
  const installations = useGitHubResource<Installation[]>(
    "installations",
    {},
    active && !repo,
  );
  const repositories = useGitHubResource<GitHubRepo[]>(
    "repositories",
    { installationId: installation },
    active && !repo && installation !== null,
  );
  const branches = useGitHubResource<GitHubBranch[]>(
    "branches",
    repoInput,
    active && !!repo,
  );
  const commits = useGitHubResource<GitHubCommit[]>(
    "commits",
    { ...repoInput, ref: refName },
    active && !!repo && view === "history",
    active && !!repo,
  );
  const prs = useGitHubResource<GitHubPR[]>(
    "pulls",
    repoInput,
    active && !!repo && view === "prs",
  );
  const runs = useGitHubResource<GitHubRun[]>(
    "runs",
    { ...repoInput, ...(runSha ? { sha: runSha } : {}) },
    active && !!repo && view === "actions",
  );
  const onIndex = useCallback(
    (items: GitHubSearchItem[]) =>
      setSearchIndex((previous) => {
        const combined = unique(
          [
            ...previous,
            ...items.map((i) => ({ ...i, text: i.text.slice(0, 50_000) })),
          ].map((i) => ({ ...i, id: i.key })),
        );
        let total = 0;
        return combined
          .reverse()
          .filter((i) => {
            total += i.text.length;
            return total < 4_000_000;
          })
          .slice(0, 256)
          .reverse();
      }),
    [],
  );
  const clear = () => {
    setMobileNav(false);
    setRepositoryState(null);
    setRepo(null);
    setInstallation(null);
    setSelection(null);
    setKnownPRs([]);
    setKnownRuns([]);
    setSearchIndex([]);
    setRefName("");
    setRunSha("");
    setQuery("");
    setLinked(false);
    setRepoError("");
  };
  useEffect(() => {
    const c = new AbortController();
    void githubRequest<GitHubAuth>("status", {}, c.signal)
      .then(setAuth)
      .catch((e) => {
        if (!c.signal.aborted) setAuthError(e.message);
      });
    return () => {
      c.abort();
      opening.current?.abort();
    };
  }, []);
  useEffect(() => {
    latestAuth.current = auth;
  }, [auth]);
  useEffect(
    () => () => {
      if (latestAuth.current?.phase === "pending")
        void githubRequest("disconnect").catch(() => {});
    },
    [],
  );
  useEffect(() => {
    if (auth?.phase !== "pending") return;
    const c = new AbortController();
    const timer = setTimeout(
      () =>
        void githubRequest<GitHubAuth>("poll", {}, c.signal)
          .then(setAuth)
          .catch((e) => {
            if (!c.signal.aborted) {
              setAuthError(e.message);
              setAuth((a) => (a ? { ...a, phase: "error" } : a));
            }
          }),
      Math.max(500, auth.pollAfterMs ?? 5000),
    );
    return () => {
      clearTimeout(timer);
      c.abort();
    };
  }, [auth]);
  useEffect(() => {
    if (installations.result?.data.length === 1)
      setInstallation(installations.result.data[0].id);
  }, [installations.result]);
  useEffect(() => {
    if (prs.result) {
      setKnownPRs((previous) => unique([...previous, ...prs.result!.data]));
      onIndex(
        prs.result.data.map((p) => ({
          key: `pr-${p.number}`,
          title: `#${p.number} ${p.title}`,
          text: `${p.body} ${p.author} ${p.headRef}`,
          selection: { kind: "pr", id: p.number },
        })),
      );
    }
  }, [prs.result, onIndex]);
  useEffect(() => {
    if (runs.result) {
      setKnownRuns((previous) => unique([...previous, ...runs.result!.data]));
      onIndex(
        runs.result.data.map((r) => ({
          key: `run-${r.id}`,
          title: `${r.name} #${r.number} ${r.title}`,
          text: `${r.headSha} ${r.branch} ${r.status} ${r.conclusion}`,
          selection: { kind: "run", id: r.id },
        })),
      );
    }
  }, [runs.result, onIndex]);
  useEffect(() => {
    if (commits.result)
      onIndex(
        commits.result.data.map((c) => ({
          key: `commit-${c.sha}`,
          title: c.title,
          text: `${c.message} ${c.sha} ${c.author}`,
          selection: { kind: "commit", id: c.sha },
        })),
      );
  }, [commits.result, onIndex]);
  useEffect(() => {
    const fault = [
      branches.error,
      commits.error,
      prs.error,
      runs.error,
      installations.error,
      repositories.error,
    ].find((e) => e?.code === "AUTH_REQUIRED");
    if (fault) {
      setAuth((a) =>
        a ? { ...a, phase: "expired", message: fault.message } : a,
      );
      setRepo(null);
      setSearchIndex([]);
      setKnownPRs([]);
      setKnownRuns([]);
    }
  }, [
    branches.error,
    commits.error,
    prs.error,
    runs.error,
    installations.error,
    repositories.error,
  ]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        search.current?.focus();
      }
      if (e.key === "Escape") {
        setQuery("");
        setSelection(null);
        setMobileNav(false);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const connect = async (mode: "mock" | "live") => {
    setAuthBusy(true);
    setAuthError("");
    clear();
    try {
      setAuth(await githubRequest<GitHubAuth>("start", { mode, scenario }));
    } catch (e) {
      setAuthError(e instanceof Error ? e.message : "接続できませんでした。");
    } finally {
      setAuthBusy(false);
    }
  };
  const disconnect = async () => {
    opening.current?.abort();
    setAuthBusy(true);
    try {
      setAuth(await githubRequest<GitHubAuth>("disconnect"));
      clear();
      setAuthError("");
    } catch (e) {
      setAuthError(
        e instanceof Error ? e.message : "切断状態を確認できませんでした。",
      );
    } finally {
      setAuthBusy(false);
    }
  };
  const open = async (r: GitHubRepo) => {
    opening.current?.abort();
    const c = new AbortController();
    opening.current = c;
    setRepoBusy(true);
    setRepoError("");
    try {
      const value = await githubRequest<GitHubResult<GitHubRepo>>(
        "open",
        { repository: r.fullName },
        c.signal,
      );
      if (!c.signal.aborted) {
        setRepo(value.data);
        setRepositoryState(value);
        setView("history");
        setRefName("");
        setSelection(null);
        setSearchIndex([]);
        setKnownRuns([]);
        setKnownPRs([]);
      }
    } catch (e) {
      if (!c.signal.aborted)
        setRepoError(e instanceof Error ? e.message : "開けませんでした。");
    } finally {
      if (!c.signal.aborted) setRepoBusy(false);
    }
  };
  const choose = (s: Selection) => {
    setDetailFocus(undefined);
    setSelection(s);
    setView(
      s.kind === "commit" ? "history" : s.kind === "pr" ? "prs" : "actions",
    );
    setQuery("");
    setMobileNav(false);
  };
  const chooseSearch = (item: GitHubSearchItem) => {
    choose(item.selection);
    setDetailFocus(item.focus);
    setFocusEpoch((n) => n + 1);
  };
  const navigate = (v: View) => {
    setView(v);
    setSelection(null);
    setMobileNav(false);
  };
  const chooseBranch = (id: string) => {
    setRefName(id === "all" ? "" : id.replace(/^refs\/heads\//, ""));
    setView("history");
    setSelection(null);
    setMobileNav(false);
  };
  const graph = useMemo(
    () => ({
      ...githubGraph(commits.result?.data ?? [], branches.result?.data ?? []),
      hasMore: !!commits.result?.nextPage,
    }),
    [commits.result, branches.result],
  );
  const term = query.trim().toLocaleLowerCase();
  const found = term
    ? searchIndex
        .filter((i) =>
          `${i.title} ${i.text}`.toLocaleLowerCase().includes(term),
        )
        .slice(0, 30)
    : [];
  const foundBranches = term
    ? (branches.result?.data ?? []).filter((b) =>
        b.name.toLocaleLowerCase().includes(term),
      )
    : [];
  const filteredPRs = (prs.result?.data ?? []).filter(
    (p) =>
      filter === "all" ||
      (filter === "open"
        ? p.state === "open"
        : p.state === "open" &&
          !p.draft &&
          Date.now() - new Date(p.updatedAt).getTime() >= 3 * 86400000),
  );
  const filteredRuns = (runs.result?.data ?? []).filter(
    (r) =>
      runFilter === "all" ||
      (runFilter === "failure"
        ? r.conclusion === "failure"
        : r.status === "in_progress"),
  );
  const refreshMetadata = async () => {
    if (!repo) return;
    opening.current?.abort();
    const c = new AbortController();
    opening.current = c;
    setRepoBusy(true);
    setRepoError("");
    try {
      const value = await githubRequest<GitHubResult<GitHubRepo>>(
        "open",
        { repository: repo.fullName, refresh: true },
        c.signal,
      );
      if (!c.signal.aborted) {
        setRepositoryState(value);
        setRepo(value.data);
      }
    } catch (error) {
      if (!c.signal.aborted)
        setRepoError(
          error instanceof Error
            ? error.message
            : "基本情報を更新できませんでした。",
        );
    } finally {
      if (!c.signal.aborted) setRepoBusy(false);
    }
  };
  const refresh = () => {
    void refreshMetadata();
    if (view === "history") {
      commits.reload();
      branches.reload();
    } else if (view === "prs") prs.reload();
    else runs.reload();
  };
  return (
    <div className={`app-shell github-workspace ${quiet ? "quiet-mode" : ""}`}>
      <a className="skip-link" href="#github-main">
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
        id="github-navigation"
        className={`sidebar ${mobileNav ? "mobile-open" : ""}`}
        aria-label="GitHubのナビゲーション"
      >
        <div className="brand">
          <img src="/grove.svg" alt="" />
          <span>
            grove<span className="brand-period">.</span>
          </span>
          <span className="prototype-badge">GitHub</span>
        </div>
        {repo ? (
          <button
            className="workspace local-repo-switch"
            onClick={() => {
              setRepo(null);
              setSelection(null);
            }}
          >
            <span className="workspace-avatar">
              <Icon name="repo" size={19} />
            </span>
            <div>
              <strong>{repo.fullName.split("/")[1]}</strong>
              <span>リポジトリを切り替える</span>
            </div>
            <Icon name="chevron" size={13} />
          </button>
        ) : (
          <div className="workspace">
            <Icon name="repo" />
            <div>
              <strong>GitHubをつなぐ</strong>
              <span>必要なときだけ、読み取る</span>
            </div>
          </div>
        )}
        <div className="nav-label">開発のつながり</div>
        {(
          [
            { id: "history", label: "開発の流れ", icon: "flow" },
            { id: "prs", label: "Pull Requests", icon: "pr" },
            { id: "actions", label: "Actions", icon: "play" },
          ] as const
        ).map((n) => (
          <button
            className={`nav-item ${view === n.id && repo ? "active" : ""}`}
            key={n.id}
            disabled={!repo}
            onClick={() => navigate(n.id)}
          >
            <Icon name={n.icon} />
            <span>{n.label}</span>
            <span className="nav-count">
              {n.id === "prs"
                ? knownPRs.length || "—"
                : n.id === "actions"
                  ? knownRuns.length || "—"
                  : ""}
            </span>
          </button>
        ))}
        {repo && (
          <>
            <div className="sidebar-separator" />
            <div className="nav-label branches-heading">
              取得済みのブランチ
              <span>{branches.result?.data.length ?? "—"}</span>
            </div>
            <div className="local-branches">
              {branches.result?.data.map((b, i) => (
                <button
                  className={`branch-nav ${refName === b.name ? "active" : ""}`}
                  key={b.name}
                  onClick={() => chooseBranch(`refs/heads/${b.name}`)}
                  title={b.name}
                >
                  <span
                    className="branch-color"
                    style={{
                      backgroundColor: graph.branches[i]?.color ?? "#7b8f71",
                    }}
                  />
                  <span>{b.name}</span>
                </button>
              ))}
            </div>
            <More
              next={branches.result?.nextPage}
              loading={branches.loading}
              onMore={branches.more}
            />
            <DataState {...branches} retry={branches.reload} />
          </>
        )}
        <div className="sidebar-bottom">
          <div className="local-note">
            <span className="local-note-icon">
              <Icon name="leaf" size={18} />
            </span>
            <strong>静かにつながる。</strong>
            <p>
              手動で取得。自動監視なし。
              <br />
              変更操作はありません。
            </p>
          </div>
          <button className="help-button" onClick={onBack}>
            <Icon name="repo" size={16} />
            {local ? `ローカルの ${local.name} に戻る` : "サンプルに戻る"}
          </button>
          {auth?.phase === "connected" && (
            <button
              className="help-button github-disconnect"
              onClick={() => void disconnect()}
              disabled={authBusy}
            >
              <Icon name="close" size={15} />
              GitHub接続を切断
            </button>
          )}
          <div className="sidebar-profile">
            <Icon name="lock" size={17} />
            <div>
              <strong>
                {auth?.mode === "mock"
                  ? "モック環境 · 外部通信なし"
                  : "GitHub · 読み取り専用"}
              </strong>
              <span>認証情報はBackendのメモリ内</span>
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
              aria-controls="github-navigation"
              aria-expanded={mobileNav}
              onClick={() => setMobileNav(true)}
              aria-label="ナビゲーションを開く"
            >
              <Icon name="list" />
            </button>
            <Icon name="repo" size={17} />
            <span>GitHub</span>
            <span className="breadcrumb-slash">/</span>
            <strong>{repo?.fullName ?? "接続"}</strong>
          </div>
          <div className="topbar-right">
            <span className={`source-label ${auth?.mode ?? "unconnected"}`}>
              {auth?.mode === "mock"
                ? "MOCK · 外部通信なし"
                : auth?.phase === "connected"
                  ? "GitHub 実データ"
                  : "未接続"}
            </span>
            <button
              className="outline-button"
              onClick={onBack}
              aria-label="ローカル画面に戻る"
            >
              <Icon name="repo" size={15} />
              <span>ローカルへ</span>
            </button>
          </div>
        </header>
        <main id="github-main" tabIndex={-1}>
          {!active ? (
            <section className="github-connect-layout">
              <div className="github-connect-story">
                <div className="eyebrow">THE NEXT CHAPTER, CONNECTED.</div>
                <h1>
                  手元の景色に、
                  <br />
                  チームの流れを。
                </h1>
                <p>
                  コミットからPRへ。レビューから実行結果へ。
                  <br />
                  開発のつながりを、ひとつずつたどります。
                </p>
                <div className="github-connect-illustration">
                  <Icon name="branch" size={35} />
                  <span />
                  <Icon name="pr" size={35} />
                  <span />
                  <Icon name="play" size={35} />
                </div>
                <div className="github-quiet-promise">
                  <Icon name="leaf" size={18} />
                  <span>常時監視も、通知の割り込みもありません。</span>
                </div>
              </div>
              <div className="github-connect-card">
                <span className="eyebrow">READ ONLY CONNECTION</span>
                <h2>
                  {auth?.phase === "pending"
                    ? "接続の準備をしています"
                    : "GitHubを、必要なときに。"}
                </h2>
                {auth?.phase === "pending" ? (
                  <>
                    <span className={`source-label ${auth.mode}`}>
                      {auth.mode === "mock" ? "モック認証" : "Device Flow"}
                    </span>
                    <div className="device-code" aria-label="認証コード">
                      {auth.code}
                    </div>
                    <p>
                      {auth.mode === "mock"
                        ? "モックの認証応答を待っています。実アカウントの認証や外部通信は行いません。"
                        : "GitHubの画面でこのコードとApp名を確認し、読み取りを許可してください。"}
                    </p>
                    {auth.mode === "live" && (
                      <a
                        className="primary-button"
                        target="_blank"
                        rel="noreferrer noopener"
                        href={auth.verificationUri}
                      >
                        GitHubでコードを入力
                      </a>
                    )}
                    <p className="micro-note">
                      有効期限{" "}
                      {auth.expiresAt ? githubTime(auth.expiresAt) : "未取得"}
                    </p>
                    <button
                      className="outline-button wide"
                      onClick={() => void disconnect()}
                    >
                      認証をキャンセル
                    </button>
                  </>
                ) : (
                  <>
                    <p>まずはモックで、接続から探索までを試せます。</p>
                    {(auth?.message || authError) && (
                      <p className="repo-error" role="alert">
                        {authError || auth?.message}
                      </p>
                    )}
                    <label className="github-scenario">
                      モックの動作
                      <select
                        value={scenario}
                        onChange={(e) => setScenario(e.target.value)}
                        disabled={authBusy}
                      >
                        <option value="success">正常に接続</option>
                        <option value="denied">認証を拒否</option>
                        <option value="expired">コードが期限切れ</option>
                        <option value="pending">
                          認証待ち（キャンセル用）
                        </option>
                        <option value="network">一時的な通信障害</option>
                        <option value="rate">PR取得でAPI制限</option>
                        <option value="permission">PRの権限不足</option>
                      </select>
                    </label>
                    <button
                      className="primary-button"
                      disabled={authBusy}
                      onClick={() => void connect("mock")}
                    >
                      <Icon name="flow" size={17} />
                      {authBusy ? "準備中…" : "GitHub連携をモックで試す"}
                    </button>
                    <div className="repo-dialog-divider">
                      <span />
                      実接続
                      <span />
                    </div>
                    <button
                      className="outline-button wide"
                      disabled={authBusy || !auth?.liveConfigured}
                      onClick={() => void connect("live")}
                    >
                      <Icon name="lock" size={16} />
                      GitHubに接続する
                    </button>
                    <p className="micro-note">
                      {auth?.liveConfigured
                        ? "Appへのアクセス許可はGitHubの画面で行います。"
                        : "実接続は未設定です。App登録と実アカウント利用の承認後に有効化します。"}
                    </p>
                  </>
                )}
              </div>
            </section>
          ) : !repo ? (
            <section className="github-picker">
              <div className="page-heading">
                <div>
                  <div className="eyebrow">CHOOSE YOUR NEXT CHAPTER</div>
                  <h1>どの開発を、たどりますか。</h1>
                  <p>Appのインストール対象から、リポジトリを選びます。</p>
                </div>
                <button
                  className="outline-button"
                  onClick={() => void disconnect()}
                  disabled={authBusy}
                >
                  接続を切断
                </button>
              </div>
              <div className="github-installations">
                <h2>アクセスできるインストール</h2>
                <DataState {...installations} retry={installations.reload} />
                {installations.result?.data.map((i) => (
                  <button
                    key={i.id}
                    className={installation === i.id ? "active" : ""}
                    disabled={i.suspended}
                    onClick={() => setInstallation(i.id)}
                  >
                    <Icon name="repo" size={18} />
                    {i.account}
                    {i.suspended ? "（停止中）" : ""}
                    <Icon name="chevron" size={14} />
                  </button>
                ))}
                <More
                  next={installations.result?.nextPage}
                  loading={installations.loading}
                  onMore={installations.more}
                />
                {installations.result?.data.length === 0 && (
                  <p className="github-empty-copy">
                    インストールが見つかりません。Appを対象アカウントへインストールし、対象リポジトリを選択してください。
                    {auth.installationUrl && auth.mode === "live" && (
                      <a
                        href={auth.installationUrl}
                        target="_blank"
                        rel="noreferrer noopener"
                      >
                        Appのインストール画面を開く
                      </a>
                    )}
                  </p>
                )}
              </div>
              {installation !== null && (
                <div className="github-repository-list">
                  <h2>選択されているリポジトリ</h2>
                  <DataState {...repositories} retry={repositories.reload} />
                  {repositories.result?.data.map((r) => (
                    <button
                      className="github-repo-card"
                      key={r.id}
                      disabled={repoBusy}
                      onClick={() => void open(r)}
                    >
                      <Icon name="repo" size={22} />
                      <span>
                        <strong>{r.fullName}</strong>
                        <small>
                          {r.private ? "Private" : "Public"}
                          {r.archived ? " · Archived" : ""}
                        </small>
                        <p>{r.description}</p>
                      </span>
                      <Icon name="chevron" size={16} />
                    </button>
                  ))}
                  <More
                    next={repositories.result?.nextPage}
                    loading={repositories.loading}
                    onMore={repositories.more}
                  />
                  {repositories.result?.data.length === 0 && (
                    <p className="github-empty-copy">
                      このインストールで読めるリポジトリがありません。Appの選択対象と、利用者自身の権限を確認してください。
                    </p>
                  )}
                  {repoBusy && <p role="status">基本情報を読み込んでいます…</p>}
                  {repoError && (
                    <p className="repo-error" role="alert">
                      {repoError}
                    </p>
                  )}
                </div>
              )}
            </section>
          ) : (
            <>
              <div className="page-heading">
                <div>
                  <div className="eyebrow">YOUR DEVELOPMENT, CONNECTED.</div>
                  <h1>
                    {view === "history"
                      ? "開発の流れ"
                      : view === "prs"
                        ? "Pull Requests"
                        : "Actions"}
                    <span className="heading-mark">
                      <Icon
                        name={
                          view === "history"
                            ? "flow"
                            : view === "prs"
                              ? "pr"
                              : "play"
                        }
                        size={29}
                      />
                    </span>
                  </h1>
                  <p>{repo.description || repo.fullName}</p>
                </div>
                <button className="outline-button" onClick={refresh}>
                  <Icon name="clock" size={15} />
                  手動更新
                </button>
              </div>
              <div className="github-metadata-state">
                <DataState
                  result={repositoryState}
                  loading={repoBusy}
                  error={
                    repoError ? { code: "METADATA", message: repoError } : null
                  }
                  retry={() => void refreshMetadata()}
                />
              </div>
              <div className="github-repo-context">
                <span>
                  <Icon name="repo" size={15} />
                  {repo.fullName}
                </span>
                <span>
                  <Icon name="lock" size={13} />
                  {repo.private ? "Private" : "Public"}
                </span>
                <span>
                  <Icon name="branch" size={14} />
                  {refName || repo.defaultBranch}
                </span>
                {local && (
                  <button
                    className={linked ? "active" : ""}
                    onClick={() => setLinked(!linked)}
                  >
                    <Icon name="commit" size={14} />
                    {linked
                      ? `ローカル ${local.name} と照合中`
                      : "ローカルのSHAと照合する"}
                  </button>
                )}
              </div>
              <div className="github-search-row">
                <div className="local-search-field">
                  <Icon name="search" size={17} />
                  <input
                    ref={search}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    aria-label="取得済みGitHub情報を検索"
                    placeholder="取得済みのコミット、PR、実行、コメントを検索"
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && found[0]) chooseSearch(found[0]);
                    }}
                  />
                  <kbd>Ctrl K</kbd>
                  {query && (
                    <button
                      className="icon-button"
                      aria-label="検索をクリア"
                      onClick={() => setQuery("")}
                    >
                      <Icon name="close" size={14} />
                    </button>
                  )}
                </div>
                <button
                  className="density-button"
                  aria-pressed={quiet}
                  aria-label={
                    quiet
                      ? "情報量：要点のみ。標準に切り替える"
                      : "情報量：標準。要点のみに切り替える"
                  }
                  onClick={() => setQuiet(!quiet)}
                >
                  <Icon name="sliders" size={15} />
                  <span>{quiet ? "情報量：要点のみ" : "情報量：標準"}</span>
                </button>
              </div>
              {term && (
                <section
                  className="local-search-results"
                  aria-label="GitHub検索結果"
                >
                  <span>
                    {found.length + foundBranches.length}件の候補 ·
                    取得済み情報だけを検索（追加通信なし）
                  </span>
                  {found.map((i) => (
                    <button key={i.key} onClick={() => chooseSearch(i)}>
                      <Icon
                        name={
                          i.selection.kind === "commit"
                            ? "commit"
                            : i.selection.kind === "pr"
                              ? "pr"
                              : "play"
                        }
                        size={17}
                      />
                      <span>
                        <strong>{i.title}</strong>
                        <small>
                          {i.text.replaceAll("\n", " ").slice(0, 90)}
                        </small>
                      </span>
                      <Icon name="chevron" size={13} />
                    </button>
                  ))}
                  {foundBranches.map((b) => (
                    <button
                      key={b.name}
                      onClick={() => {
                        chooseBranch(`refs/heads/${b.name}`);
                        setQuery("");
                      }}
                    >
                      <Icon name="branch" size={17} />
                      <strong>{b.name}</strong>
                    </button>
                  ))}
                </section>
              )}
              <div className="content-topline">
                <div className="content-tabs">
                  {(
                    [
                      { id: "history", label: "履歴を探索", icon: "flow" },
                      { id: "prs", label: "Pull Requests", icon: "pr" },
                      { id: "actions", label: "Actions", icon: "play" },
                    ] as const
                  ).map((n) => (
                    <button
                      key={n.id}
                      onClick={() => navigate(n.id)}
                      aria-pressed={view === n.id}
                      className={view === n.id ? "active" : ""}
                    >
                      <Icon name={n.icon} size={16} />
                      {n.label}
                    </button>
                  ))}
                </div>
                <span className="github-fetch-note">
                  自動更新なし · 読み取り専用
                </span>
              </div>
              <div
                className={`explorer-layout ${selection ? "has-detail" : ""}`}
              >
                <div className="github-main-content">
                  {view === "history" ? (
                    <>
                      <DataState {...commits} retry={commits.reload} />
                      {commits.result ? (
                        <History
                          data={graph}
                          allowUnloadedBranches
                          branch={refName ? `refs/heads/${refName}` : "all"}
                          setBranch={chooseBranch}
                          selection={selection}
                          onSelect={choose}
                          quiet={quiet}
                          story={story}
                          setStory={setStory}
                        />
                      ) : (
                        <div className="github-awaiting">
                          <Icon name="flow" size={30} />
                          <p>
                            {commits.loading
                              ? "GitHubの履歴を読み込んでいます。"
                              : "履歴を取得できていません。状態を確認し、再試行してください。"}
                          </p>
                        </div>
                      )}
                      <More
                        next={commits.result?.nextPage}
                        loading={commits.loading}
                        onMore={commits.more}
                      />
                      {selection?.kind === "commit" &&
                        !graph.commits.some((c) => c.id === selection.id) && (
                          <p className="micro-note">
                            選択した変更は、この枝の取得済み履歴の外にあります。詳細は右側で確認できます。
                          </p>
                        )}
                    </>
                  ) : view === "prs" ? (
                    <section className="list-panel">
                      <div className="section-toolbar">
                        <div className="section-heading">
                          <h2>変更の、その先へ</h2>
                          <span>
                            {prs.result?.data.length ?? "—"}件 取得済み
                          </span>
                        </div>
                      </div>
                      <div className="list-filters">
                        {[
                          { id: "all", label: "すべて" },
                          { id: "open", label: "進行中" },
                          { id: "stale", label: "滞留中" },
                        ].map((f) => (
                          <button
                            key={f.id}
                            className={filter === f.id ? "active" : ""}
                            onClick={() => setFilter(f.id)}
                            aria-pressed={filter === f.id}
                          >
                            {f.label}
                          </button>
                        ))}
                      </div>
                      <DataState {...prs} retry={prs.reload} />
                      {filter === "stale" && (
                        <div className="list-hint">
                          <Icon name="clock" size={14} />
                          取得済みのOpen PRから、3日以上更新のないものを表示
                        </div>
                      )}
                      <div className="pr-list">
                        {filteredPRs.map((p) => (
                          <button
                            className={`pr-row ${selection?.kind === "pr" && selection.id === p.number ? "selected" : ""}`}
                            key={p.number}
                            onClick={() => choose({ kind: "pr", id: p.number })}
                          >
                            <span
                              className={`pr-state-icon ${p.merged ? "merged" : p.draft ? "draft" : "open"}`}
                            >
                              <Icon
                                name={p.merged ? "merge" : "pr"}
                                size={21}
                              />
                            </span>
                            <span className="pr-row-content">
                              <span className="pr-row-kicker">
                                <span>#{p.number}</span>
                                <span>
                                  {p.merged
                                    ? "合流済み"
                                    : p.draft
                                      ? "下書き"
                                      : p.state === "open"
                                        ? "Open"
                                        : "Closed"}
                                </span>
                              </span>
                              <strong>{p.title}</strong>
                              {!quiet && (
                                <span className="pr-summary">{p.body}</span>
                              )}
                              <span className="pr-row-meta">
                                <Avatar
                                  initials={p.author.slice(0, 2).toUpperCase()}
                                  small
                                />
                                {p.author}
                                <span>·</span>
                                {githubTime(p.updatedAt)}
                                <span className="row-branch">{p.headRef}</span>
                              </span>
                            </span>
                            <Icon name="chevron" size={14} />
                          </button>
                        ))}
                        {prs.result && filteredPRs.length === 0 && (
                          <p className="github-empty-copy">
                            取得済みの範囲には、この条件のPRがありません。
                          </p>
                        )}
                      </div>
                      <More
                        next={prs.result?.nextPage}
                        loading={prs.loading}
                        onMore={prs.more}
                      />
                    </section>
                  ) : (
                    <section className="list-panel">
                      <div className="section-toolbar">
                        <div className="section-heading">
                          <h2>チェックの流れ</h2>
                          <span>
                            {runs.result?.data.length ?? "—"}件 取得済み
                          </span>
                        </div>
                      </div>
                      {runSha && (
                        <div className="github-sha-filter">
                          <code>{runSha.slice(0, 12)}</code>の実行
                          <button
                            className="text-button"
                            onClick={() => setRunSha("")}
                          >
                            絞り込みを解除
                          </button>
                        </div>
                      )}
                      <div className="list-filters">
                        {[
                          { id: "all", label: "すべて" },
                          { id: "failure", label: "失敗" },
                          { id: "running", label: "実行中" },
                        ].map((f) => (
                          <button
                            key={f.id}
                            onClick={() => setRunFilter(f.id)}
                            className={runFilter === f.id ? "active" : ""}
                          >
                            {f.label}
                          </button>
                        ))}
                      </div>
                      <DataState {...runs} retry={runs.reload} />
                      <div className="run-list">
                        {filteredRuns.map((r) => (
                          <button
                            className={`run-row ${selection?.kind === "run" && selection.id === r.id ? "selected" : ""}`}
                            key={r.id}
                            onClick={() => choose({ kind: "run", id: r.id })}
                          >
                            <Icon name="play" size={19} />
                            <span className="run-content">
                              <span className="run-kicker">
                                {r.name}
                                <span>#{r.number}</span>
                              </span>
                              <strong>{r.title}</strong>
                              <span className="run-branch">
                                <Icon name="branch" size={12} />
                                {r.branch}
                                <code>{r.headSha.slice(0, 8)}</code>
                              </span>
                            </span>
                            <span className="run-end">
                              <RunBadge
                                status={r.status}
                                conclusion={r.conclusion}
                              />
                              <small>{githubTime(r.updatedAt)}</small>
                            </span>
                          </button>
                        ))}
                        {runs.result && filteredRuns.length === 0 && (
                          <p className="github-empty-copy">
                            取得済みの範囲には、この条件の実行がありません。
                          </p>
                        )}
                      </div>
                      <More
                        next={runs.result?.nextPage}
                        loading={runs.loading}
                        onMore={runs.more}
                      />
                    </section>
                  )}
                </div>
                {selection && (
                  <GitHubDetails
                    key={focusEpoch}
                    focus={detailFocus}
                    repo={repo}
                    selection={selection}
                    onSelect={choose}
                    onClose={() => setSelection(null)}
                    local={linked ? local : null}
                    onLocalCommit={onLocalCommit}
                    knownRuns={knownRuns}
                    onRuns={(sha) => {
                      setRunSha(sha);
                      setRunFilter("all");
                      setView("actions");
                      setSelection(null);
                    }}
                    onIndex={onIndex}
                  />
                )}
              </div>
              <footer className="page-footer">
                <span className="footer-brand">
                  <Icon name="flow" size={14} />
                  grove
                </span>
                <span>
                  {auth.mode === "mock"
                    ? "GitHub連携のモック環境 · 実接続は未検証"
                    : "GitHub REST API · 手動取得"}
                </span>
                <span>READ ONLY · NO BACKGROUND MONITORING</span>
              </footer>
            </>
          )}
        </main>
      </div>
    </div>
  );
}

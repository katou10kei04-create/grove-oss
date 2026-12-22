import { useEffect, useRef, useState } from "react";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import History from "./History";
import { useMobileMenuFocus } from "./explorer-focus";
import type { DetailFocusRequest } from "./explorer-focus";
import { LocalWorkspace, RepositoryDialog } from "./LocalRepository";
import type { LocalRepository } from "./git-types";
import GitHubWorkspace from "./GitHubWorkspace";
import {
  Avatar,
  DetailPanel,
  EmptyState,
  Modal,
  SearchDialog,
  StatusMark,
} from "./components";
import {
  branches,
  branchName,
  isStale,
  pullRequests,
  runs,
  statusLabels,
} from "./model";
import type { BranchId, Selection, Status, View } from "./model";

const nav: { id: View; label: string; icon: IconName; count?: number }[] = [
  { id: "history", label: "開発の流れ", icon: "flow" },
  { id: "prs", label: "Pull Requests", icon: "pr", count: 4 },
  { id: "actions", label: "Actions", icon: "play" },
];
const headings: Record<View, { title: string; subtitle: string }> = {
  history: {
    title: "開発の流れ",
    subtitle: "枝をたどると、変更の背景が見えてくる。",
  },
  prs: {
    title: "Pull Requests",
    subtitle: "いま進んでいる変更と、次の一歩を見つける。",
  },
  actions: {
    title: "Actions",
    subtitle: "変更を支えるチェックの流れを、確かめる。",
  },
};

export default function App() {
  const [view, setView] = useState<View>("history");
  const [selection, updateSelection] = useState<Selection | null>(() =>
    window.matchMedia("(max-width: 850px)").matches
      ? null
      : { kind: "commit", id: "c18" },
  );
  const [searchFocus, setSearchFocus] = useState<DetailFocusRequest>();
  const setSelection = (next: Selection | null) => {
    setSearchFocus(undefined);
    updateSelection(next);
  };
  const [branch, setBranch] = useState<BranchId | "all">("all");
  const [quiet, setQuiet] = useState(false);
  const [story, setStory] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [showMergedBranches, setShowMergedBranches] = useState(false);
  const [prFilter, setPrFilter] = useState<"open" | "stale" | "merged" | "all">(
    "open",
  );
  const [runFilter, setRunFilter] = useState<"all" | Status>("all");
  const [runBranch, setRunBranch] = useState("all");
  const [mobileNav, setMobileNav] = useState(false);
  const mobileFocus = useMobileMenuFocus(mobileNav);
  const [localRepository, setLocalRepository] =
    useState<LocalRepository | null>(null);
  const [repositoryDialogOpen, setRepositoryDialogOpen] = useState(false);
  const [githubOpen, setGithubOpen] = useState(false);
  const [localFocus, setLocalFocus] = useState<string | undefined>();
  const searchButton = useRef<HTMLButtonElement>(null);
  const staleCount = pullRequests.filter(isStale).length;

  useEffect(() => {
    if (localRepository || githubOpen) return;
    const listener = (e: KeyboardEvent) => {
      if (document.querySelector(".repo-dialog, .help-modal")) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((open) => !open);
      }
      if (e.key === "Escape" && !document.querySelector('[role="dialog"]')) {
        setSelection(null);
        setMobileNav(false);
      }
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, [localRepository, githubOpen]);

  const select = (s: Selection) => {
    setSelection(s);
    if (s.kind === "commit") {
      setView("history");
      if (branch !== "all") setBranch("all");
    }
    if (s.kind === "pr") {
      setView("prs");
      const pr = pullRequests.find((p) => p.id === s.id)!;
      setPrFilter(pr.state === "merged" ? "merged" : "open");
    }
    if (s.kind === "run") {
      setView("actions");
      setRunFilter("all");
      setRunBranch("all");
    }
  };
  const focusBranch = (id: string | undefined) => {
    if (!id) return;
    const b = branches.find((item) => item.id === id);
    if (!b) return;
    setView("history");
    setBranch(b.id);
    setSelection({ kind: "commit", id: b.tip });
    setMobileNav(false);
  };
  const navigate = (id: View) => {
    setView(id);
    setSelection(null);
    setMobileNav(false);
  };
  const checkStale = () => {
    setView("prs");
    setPrFilter("stale");
    setSelection({
      kind: "pr",
      id: [...pullRequests.filter(isStale)].sort(
        (a, b) => b.updatedDays - a.updatedDays,
      )[0].id,
    });
  };
  const filteredPRs = pullRequests
    .filter(
      (pr) =>
        prFilter === "all" ||
        (prFilter === "stale"
          ? isStale(pr)
          : prFilter === "open"
            ? pr.state !== "merged"
            : pr.state === "merged"),
    )
    .sort((a, b) => (prFilter === "stale" ? b.updatedDays - a.updatedDays : 0));
  const filteredRuns = runs.filter(
    (r) =>
      (runFilter === "all" || r.status === runFilter) &&
      (runBranch === "all" || r.branch === runBranch),
  );

  if (githubOpen)
    return (
      <GitHubWorkspace
        local={localRepository}
        onBack={() => setGithubOpen(false)}
        onLocalCommit={(sha) => {
          setLocalFocus(sha);
          setGithubOpen(false);
        }}
      />
    );
  if (localRepository)
    return (
      <>
        <LocalWorkspace
          initial={localRepository}
          onDemo={() => setLocalRepository(null)}
          onChangeRepository={() => setRepositoryDialogOpen(true)}
          onGitHub={(repo) => {
            setLocalRepository(repo);
            setGithubOpen(true);
          }}
          focusSha={localFocus}
        />
        {repositoryDialogOpen && (
          <RepositoryDialog
            onClose={() => setRepositoryDialogOpen(false)}
            onOpen={(repo) => {
              setLocalRepository(repo);
              setRepositoryDialogOpen(false);
            }}
          />
        )}
      </>
    );

  return (
    <div className={`app-shell ${quiet ? "quiet-mode" : ""}`}>
      <a className="skip-link" href="#main-content">
        メインコンテンツへ
      </a>
      {mobileNav && (
        <button
          className="sidebar-overlay"
          aria-label="ナビゲーションを閉じる"
          onClick={() => setMobileNav(false)}
        />
      )}
      <aside
        ref={mobileFocus.menu}
        id="sample-navigation"
        className={`sidebar ${mobileNav ? "mobile-open" : ""}`}
        aria-label="ワークスペースのナビゲーション"
      >
        <div className="brand">
          <img src="/grove.svg" alt="" />
          <span>
            grove<span className="brand-period">.</span>
          </span>
          <span className="prototype-badge">prototype</span>
        </div>
        <div className="workspace">
          <span className="workspace-avatar">
            d<span>·</span>
          </span>
          <div>
            <strong>demo</strong>
            <span>チームのワークスペース</span>
          </div>
          <Icon name="lock" size={13} />
        </div>
        <div className="nav-label">ワークスペース</div>
        <nav>
          {nav.map((n) => (
            <button
              key={n.id}
              className={`nav-item ${view === n.id ? "active" : ""}`}
              onClick={() => navigate(n.id)}
              aria-current={view === n.id ? "page" : undefined}
            >
              <Icon name={n.icon} size={19} />
              <span>{n.label}</span>
              {n.count && <span className="nav-count">{n.count}</span>}
              {n.id === "actions" && (
                <span
                  className="nav-running"
                  aria-label="実行中のワークフローあり"
                />
              )}
            </button>
          ))}
        </nav>
        <div className="sidebar-separator" />
        <div className="nav-label branches-heading">
          ブランチ<span>{branches.length}</span>
        </div>
        <button
          className={`branch-nav all-branches ${view === "history" && branch === "all" ? "active" : ""}`}
          onClick={() => {
            setView("history");
            setBranch("all");
            setMobileNav(false);
          }}
        >
          <Icon name="flow" size={16} />
          <span>すべての流れ</span>
        </button>
        {branches
          .filter(
            (b) => b.id === "main" || b.id === "command" || showMergedBranches,
          )
          .map((b) => (
            <button
              className={`branch-nav ${view === "history" && branch === b.id ? "active" : ""}`}
              key={b.id}
              onClick={() => focusBranch(b.id)}
              title={`${b.name} · ${b.state}`}
            >
              <span
                className="branch-color"
                style={{ backgroundColor: b.color }}
              />
              <span>{b.name}</span>
              {b.id === "main" && <span className="default-tag">既定</span>}
            </button>
          ))}
        <button
          className="merged-toggle"
          onClick={() => setShowMergedBranches(!showMergedBranches)}
          aria-expanded={showMergedBranches}
        >
          <Icon
            name="chevron"
            size={12}
            className={showMergedBranches ? "rotated" : ""}
          />
          {showMergedBranches ? "合流した枝を隠す" : "合流した枝を表示"}
          <span>3</span>
        </button>
        <div className="sidebar-bottom">
          <div className="local-note">
            <span className="local-note-icon">
              <Icon name="leaf" size={18} />
            </span>
            <strong>探索に、集中しよう。</strong>
            <p>
              ここでの操作は、あなたの
              <br />
              リポジトリを変更しません。
            </p>
          </div>
          <button className="help-button" onClick={() => setHelpOpen(true)}>
            <Icon name="help" size={17} />
            このプロトタイプについて
          </button>
          <div className="sidebar-profile">
            <span className="profile-icon">L</span>
            <div>
              <strong>ローカルワークスペース</strong>
              <span>サンプルデータで探索中</span>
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
              aria-controls="sample-navigation"
              aria-expanded={mobileNav}
              onClick={() => setMobileNav(!mobileNav)}
              aria-label="ナビゲーションを開く"
            >
              <Icon name="list" />
            </button>
            <Icon name="repo" size={17} />
            <span>Workspace</span>
            <span className="breadcrumb-slash">/</span>
            <strong>demo-web</strong>
            <span className="private-label">
              <Icon name="lock" size={10} />
              Private
            </span>
          </div>
          <div className="topbar-right">
            <button
              className="outline-button open-local-button"
              aria-label="GitHub連携を開く"
              onClick={() => setGithubOpen(true)}
            >
              <Icon name="pr" size={16} />
              <span>GitHub</span>
            </button>
            <button
              className="outline-button open-local-button"
              aria-label="ローカルGitを開く"
              onClick={() => setRepositoryDialogOpen(true)}
            >
              <Icon name="repo" size={16} />
              <span>ローカルGitを開く</span>
            </button>
            <button
              className="global-search"
              aria-label="ワークスペースを検索"
              ref={searchButton}
              onClick={() => setSearchOpen(true)}
            >
              <Icon name="search" size={16} />
              <span>ワークスペースを検索</span>
              <kbd>Ctrl K</kbd>
            </button>
            <span className="demo-label">
              <span />
              デモ環境
            </span>
          </div>
        </header>
        <main id="main-content" tabIndex={-1}>
          <div className="page-heading">
            <div>
              <div className="eyebrow">YOUR DEVELOPMENT, CONNECTED.</div>
              <h1>
                {headings[view].title}
                <span className="heading-mark">
                  {view === "history" ? (
                    <Icon name="flow" size={29} />
                  ) : view === "prs" ? (
                    <Icon name="pr" size={29} />
                  ) : (
                    <Icon name="play" size={29} />
                  )}
                </span>
              </h1>
              <p>{headings[view].subtitle}</p>
            </div>
            <div className="page-heading-right">
              <div className="contributors">
                <Avatar initials="BD" />
                <Avatar initials="AD" />
                <Avatar initials="GD" />
              </div>
              <span>3人で育てているプロジェクト</span>
            </div>
          </div>
          {!quiet && view === "history" && (
            <section className="overview" aria-label="プロジェクトのいま">
              <div className="overview-story">
                <div className="overview-copy">
                  <span className="overview-eyebrow">
                    <span /> DEMO / THIS WEEK
                  </span>
                  <h2>
                    小さな変更が、
                    <br />
                    ひとつの体験になっていく。
                  </h2>
                  <p>
                    検索、切り替え、使い心地。
                    <br />
                    それぞれの枝で、次のデモ版が育っています。
                  </p>
                  <span className="overview-version">
                    <Icon name="tag" size={12} />
                    v0.4.0<span>からの歩み</span>
                  </span>
                </div>
                <BranchIllustration />
              </div>
              <div className="overview-snapshot">
                <div className="snapshot-top">
                  <span>いまのプロジェクト</span>
                  <Icon name="leaf" size={17} />
                </div>
                <div className="snapshot-numbers">
                  <button
                    onClick={() => {
                      navigate("prs");
                      setPrFilter("open");
                    }}
                  >
                    <strong>
                      4<span>件</span>
                    </strong>
                    <span>進行中のPR</span>
                  </button>
                  <span className="snapshot-divider" />
                  <button
                    onClick={() => {
                      navigate("actions");
                      setRunFilter("all");
                    }}
                  >
                    <strong>
                      1<span>件</span>
                    </strong>
                    <span>チェック実行中</span>
                  </button>
                </div>
                <button className="stale-callout" onClick={checkStale}>
                  <span className="stale-callout-icon">
                    <Icon name="clock" size={18} />
                  </span>
                  <span>
                    <strong>{staleCount}件のPRが、ひと休み中</strong>
                    <small>3日以上、更新が止まっています</small>
                  </span>
                  <span className="stale-action">
                    確認する
                    <Icon name="chevron" size={13} />
                  </span>
                </button>
              </div>
            </section>
          )}
          <div className="content-topline">
            <div className="content-tabs" aria-label="表示する情報">
              {nav.map((n) => (
                <button
                  key={n.id}
                  onClick={() => navigate(n.id)}
                  className={view === n.id ? "active" : ""}
                  aria-pressed={view === n.id}
                >
                  <Icon name={n.icon} size={16} />
                  {n.id === "history" ? "履歴を探索" : n.label}
                  {n.count && <span>{n.count}</span>}
                </button>
              ))}
            </div>
            <button
              className={`density-button ${quiet ? "enabled" : ""}`}
              onClick={() => setQuiet(!quiet)}
              aria-pressed={quiet}
              aria-label={
                quiet
                  ? "情報量：要点のみ。標準に切り替える"
                  : "情報量：標準。要点のみに切り替える"
              }
            >
              <Icon name={quiet ? "eye" : "sliders"} size={15} />
              <span>{quiet ? "情報量：要点のみ" : "情報量：標準"}</span>
            </button>
          </div>
          <div className={`explorer-layout ${selection ? "has-detail" : ""}`}>
            {view === "history" && (
              <History
                branch={branch}
                setBranch={(id) => {
                  setBranch(id);
                  if (id !== "all") {
                    setSelection({
                      kind: "commit",
                      id: branches.find((b) => b.id === id)!.tip,
                    });
                  }
                }}
                selection={selection}
                onSelect={(s) => setSelection(s)}
                quiet={quiet}
                story={story}
                setStory={setStory}
              />
            )}
            {view === "prs" && (
              <section className="list-panel" aria-label="Pull Request一覧">
                <div className="section-toolbar">
                  <div className="section-heading">
                    <h2>変更の、その先へ</h2>
                    <span>{filteredPRs.length}件</span>
                  </div>
                  <span className="subtle-label">サンプル / 12月3日時点</span>
                </div>
                <div className="list-filters">
                  {(
                    [
                      { id: "open", label: "進行中", count: 4 },
                      { id: "stale", label: "滞留中", count: staleCount },
                      { id: "merged", label: "合流済み", count: 3 },
                      { id: "all", label: "すべて", count: 7 },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      className={prFilter === f.id ? "active" : ""}
                      onClick={() => {
                        setPrFilter(f.id);
                        setSelection(null);
                      }}
                      aria-pressed={prFilter === f.id}
                    >
                      {f.id === "stale" && <Icon name="clock" size={13} />}{" "}
                      {f.label}
                      <span>{f.count}</span>
                    </button>
                  ))}
                </div>
                {prFilter === "stale" && (
                  <div className="list-hint">
                    <Icon name="info" size={15} />
                    3日以上更新のないOpen PRを、長く止まっている順に表示
                  </div>
                )}
                <div className="pr-list">
                  {filteredPRs.map((pr) => (
                    <button
                      className={`pr-row ${selection?.kind === "pr" && selection.id === pr.id ? "selected" : ""}`}
                      onClick={() => setSelection({ kind: "pr", id: pr.id })}
                      key={pr.id}
                      aria-pressed={
                        selection?.kind === "pr" && selection.id === pr.id
                      }
                    >
                      <span className={`pr-state-icon ${pr.state}`}>
                        <Icon
                          name={pr.state === "merged" ? "merge" : "pr"}
                          size={21}
                        />
                      </span>
                      <span className="pr-row-content">
                        <span className="pr-row-kicker">
                          <span>#{pr.id}</span>
                          {pr.state === "draft" && (
                            <span className="draft-badge">Draft</span>
                          )}
                          {pr.state === "merged" && (
                            <span className="merged-badge">Merged</span>
                          )}
                          {isStale(pr) && (
                            <span className="stale-badge">
                              <Icon name="clock" size={11} />
                              {pr.updatedDays}日間更新なし
                            </span>
                          )}
                        </span>
                        <strong>{pr.title}</strong>
                        {!quiet && (
                          <span className="pr-summary">{pr.summary}</span>
                        )}
                        <span className="pr-row-meta">
                          <Avatar initials={pr.initials} small />
                          {pr.author.split(" ")[0]}
                          <span>·</span>
                          <span>
                            {pr.updatedDays === 0
                              ? "今日更新"
                              : `${pr.updatedDays}日前に更新`}
                          </span>
                          <span className="row-branch">
                            {branchName(pr.branch)}
                          </span>
                        </span>
                      </span>
                      <span className="pr-row-end">
                        <StatusMark status={pr.status} />
                        <span className={isStale(pr) ? "needs-attention" : ""}>
                          {pr.reason}
                        </span>
                        <span className="reviewer-stack">
                          {pr.reviewers.map((r) => (
                            <Avatar key={r} initials={r} small />
                          ))}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
                <div className="list-footer">
                  <Icon name="pr" size={14} />
                  変更の背景は、PRを選んで確認できます。
                </div>
              </section>
            )}
            {view === "actions" && (
              <section className="list-panel" aria-label="Actions実行一覧">
                <div className="section-toolbar">
                  <div className="section-heading">
                    <h2>チェックの流れ</h2>
                    <span>{filteredRuns.length} runs</span>
                  </div>
                  <span className="pill neutral">
                    <Icon name="code" size={12} />
                    GitHub Actions
                  </span>
                </div>
                <div className="actions-controls">
                  <div className="list-filters">
                    {(["all", "running", "failure", "success"] as const).map(
                      (s) => (
                        <button
                          key={s}
                          className={runFilter === s ? "active" : ""}
                          onClick={() => {
                            setRunFilter(s);
                            setSelection(null);
                          }}
                          aria-pressed={runFilter === s}
                        >
                          {s === "all" ? "すべて" : statusLabels[s]}
                        </button>
                      ),
                    )}
                  </div>
                  <div className="select-wrap">
                    <select
                      aria-label="Actionsをブランチで絞り込み"
                      value={runBranch}
                      onChange={(e) => {
                        setRunBranch(e.target.value);
                        setSelection(null);
                      }}
                    >
                      <option value="all">全ブランチ</option>
                      {[...new Set(runs.map((r) => r.branch))].map((b) => (
                        <option value={b} key={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                    <Icon name="chevron" size={12} />
                  </div>
                </div>
                <div className="run-list">
                  {filteredRuns.map((run) => (
                    <button
                      className={`run-row ${selection?.kind === "run" && selection.id === run.id ? "selected" : ""}`}
                      key={run.id}
                      onClick={() => setSelection({ kind: "run", id: run.id })}
                      aria-pressed={
                        selection?.kind === "run" && selection.id === run.id
                      }
                    >
                      <span className="run-state">
                        <StatusMark status={run.status} />
                      </span>
                      <span className="run-content">
                        <span className="run-kicker">
                          {run.workflow}
                          <span>#{run.id}</span>
                        </span>
                        <strong>{run.title}</strong>
                        <span className="run-branch">
                          <Icon name="branch" size={12} />
                          {run.branch}
                          <code>{run.sha}</code>
                        </span>
                      </span>
                      <span className="run-end">
                        <span className={`run-status ${run.status}`}>
                          {statusLabels[run.status]}
                        </span>
                        <span>{run.time}</span>
                        <small>
                          <Icon name="clock" size={11} />
                          {run.duration}
                        </small>
                      </span>
                    </button>
                  ))}
                  {!filteredRuns.length && (
                    <EmptyState>
                      この条件に合う実行はありません。
                      <br />
                      状態かブランチの条件を変えてみてください。
                    </EmptyState>
                  )}
                </div>
                <div className="list-footer">
                  <Icon name="info" size={14} />
                  固定のサンプルです。自動更新や再実行は行いません。
                </div>
              </section>
            )}
            {selection && (
              <DetailPanel
                focusRequest={searchFocus}
                selection={selection}
                onSelect={select}
                onClose={() => setSelection(null)}
                onBranch={focusBranch}
              />
            )}
          </div>
          <footer className="page-footer">
            <span className="footer-brand">
              <Icon name="flow" size={14} />
              grove
            </span>
            <span>開発の流れを、ひとつの景色に。</span>
            <span>LOCAL PROTOTYPE · NO CONNECTION</span>
          </footer>
        </main>
      </div>
      {repositoryDialogOpen && (
        <RepositoryDialog
          onClose={() => setRepositoryDialogOpen(false)}
          onOpen={(repo) => {
            setLocalRepository(repo);
            setRepositoryDialogOpen(false);
            setSearchOpen(false);
          }}
        />
      )}
      {searchOpen && (
        <SearchDialog
          onClose={() => setSearchOpen(false)}
          returnFocus={searchButton.current}
          onSelect={(s, keyboard) => {
            select(s);
            setSearchFocus({ keyboard, returnTo: searchButton.current });
          }}
          onBranch={(id, keyboard) => {
            focusBranch(id);
            setSearchFocus({ keyboard, returnTo: searchButton.current });
          }}
        />
      )}
      {helpOpen && (
        <Modal
          title="このプロトタイプについて"
          onClose={() => setHelpOpen(false)}
          className="help-modal"
        >
          <div className="help-modal-head">
            <img src="/grove.svg" alt="" />
            <button
              className="icon-button"
              aria-label="説明を閉じる"
              onClick={() => setHelpOpen(false)}
            >
              <Icon name="close" />
            </button>
          </div>
          <span className="eyebrow">A SMALL BEGINNING</span>
          <h2>
            開発の流れを、
            <br />
            ひとつの景色に。
          </h2>
          <p>
            groveは、変更のつながりや背景を、見て、触れて理解するための実験です。
          </p>
          <div className="help-steps">
            <div>
              <Icon name="flow" />
              <span>
                <strong>枝をたどる</strong>ブランチを選び、分岐と合流を探索。
              </span>
            </div>
            <div>
              <Icon name="pr" />
              <span>
                <strong>止まった流れを見つける</strong>
                「滞留中」から、次の一歩を確認。
              </span>
            </div>
            <div>
              <Icon name="search" />
              <span>
                <strong>探して、直接開く</strong>Ctrl / ⌘ +
                Kでコミット、PR、Actionsを検索。
              </span>
            </div>
            <div>
              <Icon name="eye" />
              <span>
                <strong>情報量を、自分のペースに</strong>
                「要点のみ」で探索に集中。
              </span>
            </div>
          </div>
          <p className="help-scope">
            この画面は仮データです。「ローカルGitを開く」で実際の履歴に切り替えられます。GitHubには接続せず、PR・Actionsはサンプルとして表示します。
          </p>
          <button className="primary-button" onClick={() => setHelpOpen(false)}>
            探索をはじめる
            <Icon name="leaf" size={16} />
          </button>
        </Modal>
      )}
    </div>
  );
}

function BranchIllustration() {
  return (
    <svg
      className="branch-illustration"
      viewBox="0 0 280 220"
      fill="none"
      aria-hidden="true"
    >
      <g stroke="#a3c5a9" strokeWidth="2" strokeLinejoin="round">
        <path d="M56 220V146L132 70V0M132 220V70M132 172L216 88V0" opacity=".6" />
        <path d="M56 146V0M216 220V88" strokeDasharray="4 8" opacity=".35" />
        {[[56, 146], [56, 194], [132, 70], [132, 172], [216, 88], [216, 36]].map(([x, y]) => (
          <circle key={y} cx={x} cy={y} r="6" fill="#234c40" />
        ))}
        <circle cx="132" cy="70" r="13" opacity=".45" />
      </g>
      <text x="147" y="48" fill="#d7e8d2" fontSize="11" fontFamily="monospace">
        main
      </text>
    </svg>
  );
}

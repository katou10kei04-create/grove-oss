export type Status = "success" | "running" | "failure" | "queued";
export type BranchId = string;
export type Selection =
  | { kind: "commit"; id: string }
  | { kind: "pr"; id: number }
  | { kind: "run"; id: number };
export type View = "history" | "prs" | "actions";

export interface Commit {
  id: string;
  sha: string;
  title: string;
  description: string;
  author: string;
  initials: string;
  date: string;
  time: string;
  lane: number;
  branch: BranchId;
  parents: string[];
  files: { name: string; added: number; removed: number }[];
  status?: Status;
  pr?: number;
  tag?: string;
}

export interface Branch {
  id: BranchId;
  name: string;
  color: string;
  tip: string;
  state: string;
}
export const branches: Branch[] = [
  {
    id: "main",
    name: "main",
    color: "#277362",
    tip: "c17",
    state: "既定のブランチ",
  },
  {
    id: "command",
    name: "feat/command-menu",
    color: "#7d70b4",
    tip: "c18",
    state: "開発中",
  },
  {
    id: "workspace",
    name: "feat/workspace",
    color: "#c68b48",
    tip: "c15",
    state: "合流済み",
  },
  {
    id: "focus",
    name: "fix/focus-ring",
    color: "#5687ad",
    tip: "c13",
    state: "合流済み",
  },
  {
    id: "activity",
    name: "feat/activity-feed",
    color: "#c68b48",
    tip: "c06",
    state: "合流済み",
  },
];

const file = (name: string, added: number, removed = 0) => ({
  name,
  added,
  removed,
});

export const commits: Commit[] = [
  {
    id: "c18",
    sha: "a8f32e1",
    title: "キーボードだけで、目的の場所へ",
    description:
      "コマンドメニューにキーボード操作を追加。上下キーで候補を選び、Enterでページへ移動できるようにしました。フォーカスを移動する際の読み上げにも対応しています。",
    author: "Alpha Demo",
    initials: "AD",
    date: "2026-12-03",
    time: "11:42",
    lane: 1,
    branch: "command",
    parents: ["c16"],
    files: [
      file("src/components/CommandMenu.tsx", 86, 12),
      file("src/hooks/useKeyboard.ts", 34),
      file("src/styles/command-menu.css", 18, 4),
    ],
    status: "running",
    pr: 42,
  },
  {
    id: "c17",
    sha: "e71b9c4",
    title: "ワークスペースの切り替えが、ひとつに",
    description:
      "ワークスペース切り替えの変更をmainにマージしました。複数のプロジェクトを、作業の流れを保ったまま行き来できます。",
    author: "Beta Demo",
    initials: "BD",
    date: "2026-12-03",
    time: "10:18",
    lane: 0,
    branch: "main",
    parents: ["c14", "c15"],
    files: [
      file("src/components/WorkspaceSwitcher.tsx", 120, 46),
      file("src/context/WorkspaceContext.tsx", 58, 12),
    ],
    status: "success",
    pr: 41,
  },
  {
    id: "c16",
    sha: "b46d20a",
    title: "検索結果に、もう少し文脈を",
    description:
      "候補の種類と所属するワークスペースを表示。似た名前のページでも、開く前に見分けられるようにしました。",
    author: "Alpha Demo",
    initials: "AD",
    date: "2026-12-03",
    time: "09:36",
    lane: 1,
    branch: "command",
    parents: ["c11"],
    files: [file("src/components/SearchResult.tsx", 64, 20)],
    status: "success",
    pr: 42,
  },
  {
    id: "c15",
    sha: "f0298d3",
    title: "最近開いたワークスペースを手元に",
    description:
      "直近のワークスペースを先頭に表示し、切り替え時の待ち時間を短縮しました。",
    author: "Beta Demo",
    initials: "BD",
    date: "2026-12-02",
    time: "17:08",
    lane: 2,
    branch: "workspace",
    parents: ["c12"],
    files: [file("src/components/WorkspaceSwitcher.tsx", 72, 18)],
    status: "success",
    pr: 41,
  },
  {
    id: "c14",
    sha: "d7a6c91",
    title: "どこを操作しているか、迷わないように",
    description:
      "キーボード操作時のフォーカスリング改善を取り込みました。アクセシビリティの小さな改善です。",
    author: "Gamma Demo",
    initials: "GD",
    date: "2026-12-02",
    time: "16:20",
    lane: 0,
    branch: "main",
    parents: ["c10", "c13"],
    files: [file("src/styles/focus.css", 28, 8)],
    status: "success",
    pr: 39,
  },
  {
    id: "c13",
    sha: "29e8bc6",
    title: "フォーカスリングのコントラストを改善",
    description:
      "明るい背景でも操作中の要素を見つけやすくしました。マウス操作時には不要なリングを表示しません。",
    author: "Gamma Demo",
    initials: "GD",
    date: "2026-12-02",
    time: "14:52",
    lane: 3,
    branch: "focus",
    parents: ["c10"],
    files: [file("src/styles/focus.css", 28, 8)],
    status: "success",
    pr: 39,
  },
  {
    id: "c12",
    sha: "c81a5f2",
    title: "プロジェクトを行き来する入口をつくる",
    description:
      "ヘッダーにワークスペースの切り替えUIを追加しました。まずは基本的な移動を実装しています。",
    author: "Beta Demo",
    initials: "BD",
    date: "2026-12-02",
    time: "13:16",
    lane: 2,
    branch: "workspace",
    parents: ["c09"],
    files: [
      file("src/components/WorkspaceSwitcher.tsx", 104),
      file("src/context/WorkspaceContext.tsx", 58),
    ],
    status: "success",
    pr: 41,
  },
  {
    id: "c11",
    sha: "682ad4e",
    title: "どこからでも、検索をはじめられる",
    description:
      "⌘K / Ctrl+Kで開くコマンドメニューの土台を追加しました。検索対象の絞り込みと結果表示を段階的に育てていきます。",
    author: "Alpha Demo",
    initials: "AD",
    date: "2026-12-02",
    time: "11:30",
    lane: 1,
    branch: "command",
    parents: ["c09"],
    files: [
      file("src/components/CommandMenu.tsx", 148),
      file("src/hooks/useKeyboard.ts", 22),
    ],
    status: "success",
    pr: 42,
  },
  {
    id: "c10",
    sha: "93fc021",
    title: "読み込みの待ち時間にも、かたちを",
    description:
      "コンテンツの位置を予告するスケルトン表示を追加。ページが読み込まれるまでのレイアウトのずれを抑えました。",
    author: "Gamma Demo",
    initials: "GD",
    date: "2026-12-01",
    time: "17:40",
    lane: 0,
    branch: "main",
    parents: ["c09"],
    files: [
      file("src/components/Skeleton.tsx", 42),
      file("src/styles/skeleton.css", 30),
    ],
    status: "success",
  },
  {
    id: "c09",
    sha: "5f3b8e0",
    title: "サイドバーを、もっと静かに",
    description:
      "ナビゲーションの余白と色を整理しました。選択中の場所が自然と目に入り、作業中に情報が主張しすぎない構成です。",
    author: "Beta Demo",
    initials: "BD",
    date: "2026-12-01",
    time: "15:12",
    lane: 0,
    branch: "main",
    parents: ["c08"],
    files: [file("src/components/Sidebar.tsx", 24, 36)],
    status: "success",
  },
  {
    id: "c08",
    sha: "0de6a27",
    title: "チームの動きが見えるようになった",
    description:
      "アクティビティフィードをmainにマージ。チームの更新をひとつのタイムラインにまとめました。",
    author: "Beta Demo",
    initials: "BD",
    date: "2026-12-01",
    time: "11:08",
    lane: 0,
    branch: "main",
    parents: ["c07", "c06"],
    files: [
      file("src/components/ActivityFeed.tsx", 164),
      file("src/lib/activity.ts", 47),
    ],
    status: "success",
    pr: 38,
    tag: "v0.4.0",
  },
  {
    id: "c07",
    sha: "7b2d4c9",
    title: "最初の表示を、少し軽く",
    description:
      "画像の遅延読み込みを追加し、初回描画で不要な処理を減らしました。",
    author: "Gamma Demo",
    initials: "GD",
    date: "2026-11-30",
    time: "16:24",
    lane: 0,
    branch: "main",
    parents: ["c05"],
    files: [file("src/components/Image.tsx", 18, 6)],
    status: "success",
  },
  {
    id: "c06",
    sha: "15a9de2",
    title: "更新を、読みやすいひと続きに",
    description:
      "更新の種類をまとめ、同じ人による連続した操作を整理して表示します。",
    author: "Alpha Demo",
    initials: "AD",
    date: "2026-11-30",
    time: "14:50",
    lane: 2,
    branch: "activity",
    parents: ["c05"],
    files: [
      file("src/components/ActivityFeed.tsx", 164),
      file("src/lib/activity.ts", 47),
    ],
    status: "success",
    pr: 38,
  },
  {
    id: "c05",
    sha: "3ca0b71",
    title: "デモ版の、小さなはじまり",
    description:
      "プロジェクトの基本構成とデザイントークンを用意しました。ここから、チームのためのワークスペースを育てていきます。",
    author: "Beta Demo",
    initials: "BD",
    date: "2026-11-30",
    time: "09:00",
    lane: 0,
    branch: "main",
    parents: [],
    files: [
      file("package.json", 32),
      file("src/App.tsx", 56),
      file("src/styles/tokens.css", 48),
    ],
    status: "success",
  },
];

export interface PullRequest {
  id: number;
  title: string;
  summary: string;
  branch: BranchId | string;
  author: string;
  initials: string;
  state: "open" | "merged" | "draft";
  updatedDays: number;
  reason: string;
  status: Status;
  checks: number;
  reviewers: string[];
  additions: number;
  deletions: number;
  files: number;
  labels: string[];
  activities: { person: string; text: string; when: string }[];
}

export const pullRequests: PullRequest[] = [
  {
    id: 42,
    title: "どこからでも使えるコマンドメニュー",
    summary:
      "画面を切り替えずにページやワークスペースを探せるコマンドメニューを追加します。検索から移動までをキーボードだけで完結できることを目指しています。",
    branch: "command",
    author: "Alpha Demo",
    initials: "AD",
    state: "open",
    updatedDays: 0,
    reason: "レビュー待ち",
    status: "running",
    checks: 2,
    reviewers: ["BD", "GD"],
    additions: 346,
    deletions: 36,
    files: 5,
    labels: ["enhancement", "accessibility"],
    activities: [
      {
        person: "Alpha Demo",
        text: "キーボード操作と読み上げ対応を追加しました。確認をお願いします。",
        when: "今日 11:42",
      },
      {
        person: "Beta Demo",
        text: "検索結果に種類が表示されると分かりやすそうです。",
        when: "昨日 15:20",
      },
    ],
  },
  {
    id: 40,
    title: "通知の設定を、自分のペースに",
    summary:
      "通知の種類ごとに受け取り方を選べる設定画面を追加します。集中している時間には通知をまとめ、あとで確認できるようにします。",
    branch: "feat/notification-settings",
    author: "Gamma Demo",
    initials: "GD",
    state: "open",
    updatedDays: 5,
    reason: "レビューが止まっています",
    status: "success",
    checks: 3,
    reviewers: ["BD"],
    additions: 218,
    deletions: 42,
    files: 6,
    labels: ["enhancement"],
    activities: [
      {
        person: "Gamma Demo",
        text: "指摘のあった文言を修正しました。再レビューをお願いします。",
        when: "11月28日 14:10",
      },
      {
        person: "Beta Demo",
        text: "設定を保存したあとのフィードバックを確認したいです。",
        when: "11月27日 10:30",
      },
    ],
  },
  {
    id: 37,
    title: "長いページでも、現在地を見失わない",
    summary:
      "スクロール中も見出しを確認できる目次を追加します。モバイル表示での操作テストが失敗しているため、レイアウト調整が必要です。",
    branch: "feat/sticky-outline",
    author: "Beta Demo",
    initials: "BD",
    state: "open",
    updatedDays: 8,
    reason: "チェックの修正待ち",
    status: "failure",
    checks: 2,
    reviewers: ["AD"],
    additions: 164,
    deletions: 28,
    files: 4,
    labels: ["enhancement", "needs-fix"],
    activities: [
      {
        person: "Beta Demo",
        text: "モバイル幅で目次が本文に重なるケースを調査しています。",
        when: "11月25日 17:02",
      },
      {
        person: "GitHub Actions",
        text: "UI test / mobile-outline が失敗しました。",
        when: "11月25日 16:50",
      },
    ],
  },
  {
    id: 43,
    title: "ダークモードの色を整える",
    summary:
      "デザイントークンのダークモードを検討中です。まずは主要画面のコントラストと色の一貫性を確認しています。",
    branch: "feat/dark-tokens",
    author: "Gamma Demo",
    initials: "GD",
    state: "draft",
    updatedDays: 1,
    reason: "下書き",
    status: "queued",
    checks: 0,
    reviewers: [],
    additions: 82,
    deletions: 16,
    files: 2,
    labels: ["design"],
    activities: [
      {
        person: "Gamma Demo",
        text: "色の検討用に下書きを作成しました。",
        when: "昨日 16:30",
      },
    ],
  },
  {
    id: 41,
    title: "ワークスペースの切り替えをスムーズに",
    summary:
      "最近開いたワークスペースへすぐ移動できるスイッチャーを追加しました。mainへのマージが完了しています。",
    branch: "workspace",
    author: "Beta Demo",
    initials: "BD",
    state: "merged",
    updatedDays: 0,
    reason: "mainに合流済み",
    status: "success",
    checks: 3,
    reviewers: ["AD"],
    additions: 178,
    deletions: 58,
    files: 2,
    labels: ["enhancement"],
    activities: [
      {
        person: "Beta Demo",
        text: "mainにマージしました。",
        when: "今日 10:18",
      },
    ],
  },
  {
    id: 39,
    title: "キーボード操作のフォーカスを改善",
    summary: "フォーカスリングのコントラストを改善しました。",
    branch: "focus",
    author: "Gamma Demo",
    initials: "GD",
    state: "merged",
    updatedDays: 1,
    reason: "mainに合流済み",
    status: "success",
    checks: 3,
    reviewers: ["BD"],
    additions: 28,
    deletions: 8,
    files: 1,
    labels: ["accessibility"],
    activities: [
      {
        person: "Beta Demo",
        text: "確認しました。操作位置が見つけやすくなっています。",
        when: "昨日 16:20",
      },
    ],
  },
  {
    id: 38,
    title: "チームのアクティビティをタイムラインに",
    summary: "チームの更新をまとめたアクティビティフィードを追加しました。",
    branch: "activity",
    author: "Alpha Demo",
    initials: "AD",
    state: "merged",
    updatedDays: 2,
    reason: "mainに合流済み",
    status: "success",
    checks: 3,
    reviewers: ["BD"],
    additions: 211,
    deletions: 0,
    files: 2,
    labels: ["enhancement"],
    activities: [
      {
        person: "Beta Demo",
        text: "mainにマージしました。",
        when: "12月1日 11:08",
      },
    ],
  },
];

export interface Run {
  id: number;
  title: string;
  workflow: string;
  branch: string;
  sha: string;
  status: Status;
  time: string;
  duration: string;
  commitId?: string;
  pr?: number;
  jobs: { name: string; status: Status; duration: string; log: string }[];
}
export const runs: Run[] = [
  {
    id: 128,
    title: "キーボードだけで、目的の場所へ",
    workflow: "CI",
    branch: "feat/command-menu",
    sha: "a8f32e1",
    status: "running",
    time: "今日 11:42",
    duration: "1分24秒",
    commitId: "c18",
    pr: 42,
    jobs: [
      {
        name: "Type check",
        status: "success",
        duration: "18秒",
        log: "$ npm run typecheck\nTypeScript: 0 errors\nProcess completed with exit code 0.",
      },
      {
        name: "Build",
        status: "success",
        duration: "24秒",
        log: "$ npm run build\n✓ 46 modules transformed.\n✓ built in 1.28s\nProcess completed with exit code 0.",
      },
      {
        name: "UI test",
        status: "running",
        duration: "実行中",
        log: "$ npm test\nRunning 12 tests…\n✓ command menu opens with keyboard\n✓ search results include context\n… keyboard navigation in progress",
      },
    ],
  },
  {
    id: 127,
    title: "ワークスペースの切り替えが、ひとつに",
    workflow: "CI",
    branch: "main",
    sha: "e71b9c4",
    status: "success",
    time: "今日 10:18",
    duration: "2分08秒",
    commitId: "c17",
    pr: 41,
    jobs: [
      {
        name: "Type check",
        status: "success",
        duration: "17秒",
        log: "$ npm run typecheck\nTypeScript: 0 errors",
      },
      {
        name: "Build",
        status: "success",
        duration: "22秒",
        log: "$ npm run build\n✓ built in 1.24s",
      },
      {
        name: "UI test",
        status: "success",
        duration: "1分29秒",
        log: "$ npm test\n12 tests passed.\nProcess completed with exit code 0.",
      },
    ],
  },
  {
    id: 126,
    title: "検索結果に、もう少し文脈を",
    workflow: "CI",
    branch: "feat/command-menu",
    sha: "b46d20a",
    status: "success",
    time: "今日 09:36",
    duration: "1分56秒",
    commitId: "c16",
    pr: 42,
    jobs: [
      {
        name: "Type check",
        status: "success",
        duration: "16秒",
        log: "TypeScript: 0 errors",
      },
      {
        name: "Build",
        status: "success",
        duration: "20秒",
        log: "Build completed successfully.",
      },
      {
        name: "UI test",
        status: "success",
        duration: "1分20秒",
        log: "12 tests passed.",
      },
    ],
  },
  {
    id: 125,
    title: "最近開いたワークスペースを手元に",
    workflow: "CI",
    branch: "feat/workspace",
    sha: "f0298d3",
    status: "success",
    time: "昨日 17:08",
    duration: "2分02秒",
    commitId: "c15",
    pr: 41,
    jobs: [
      {
        name: "Type check",
        status: "success",
        duration: "18秒",
        log: "TypeScript: 0 errors",
      },
      {
        name: "Build",
        status: "success",
        duration: "21秒",
        log: "Build completed successfully.",
      },
      {
        name: "UI test",
        status: "success",
        duration: "1分23秒",
        log: "12 tests passed.",
      },
    ],
  },
  {
    id: 119,
    title: "長いページでも、現在地を見失わない",
    workflow: "CI",
    branch: "feat/sticky-outline",
    sha: "8c2fd10",
    status: "failure",
    time: "11月25日 16:50",
    duration: "1分48秒",
    pr: 37,
    jobs: [
      {
        name: "Type check",
        status: "success",
        duration: "17秒",
        log: "TypeScript: 0 errors",
      },
      {
        name: "Build",
        status: "success",
        duration: "19秒",
        log: "Build completed successfully.",
      },
      {
        name: "UI test",
        status: "failure",
        duration: "1分12秒",
        log: "FAIL mobile-outline.spec.ts:24\nExpected: outline does not overlap content\nReceived: outline right (392) > content left (24)\nViewport: 390 × 844\n11 passed, 1 failed\nProcess completed with exit code 1.",
      },
    ],
  },
];

export const statusLabels: Record<Status, string> = {
  success: "成功",
  running: "実行中",
  failure: "失敗",
  queued: "未実行",
};
export function branchName(id: string): string {
  return branches.find((b) => b.id === id)?.name ?? id;
}
export function isStale(pr: PullRequest): boolean {
  return pr.state === "open" && pr.updatedDays >= 3;
}
export function ancestry(tip: string, history = commits): Set<string> {
  const result = new Set<string>();
  const visit = (id: string) => {
    if (result.has(id)) return;
    result.add(id);
    history.find((c) => c.id === id)?.parents.forEach(visit);
  };
  visit(tip);
  return result;
}
export function branchHistory(
  id: BranchId,
  branchList = branches,
  history = commits,
): Set<string> {
  const tip = branchList.find((b) => b.id === id)?.tip;
  return tip ? ancestry(tip, history) : new Set();
}
export function formatDate(date: string): string {
  const [, month, day] = date.split("-");
  return `${Number(month)}月${Number(day)}日`;
}

export interface SearchResult {
  key: string;
  title: string;
  subtitle: string;
  kind: "commit" | "pr" | "run" | "branch";
  selection?: Selection;
  branch?: BranchId;
}
export function searchAll(query: string): SearchResult[] {
  const term = query.trim().toLocaleLowerCase();
  const items: SearchResult[] = [
    ...pullRequests.map((pr) => ({
      key: `pr-${pr.id}`,
      title: pr.title,
      subtitle: `Pull Request #${pr.id} · ${pr.author} · ${branchName(pr.branch)}`,
      kind: "pr" as const,
      selection: { kind: "pr" as const, id: pr.id },
    })),
    ...commits.map((c) => ({
      key: c.id,
      title: c.title,
      subtitle: `${c.sha} · ${c.author} · ${branchName(c.branch)}`,
      kind: "commit" as const,
      selection: { kind: "commit" as const, id: c.id },
    })),
    ...branches.map((b) => ({
      key: b.id,
      title: b.name,
      subtitle: `ブランチ · ${b.state}`,
      kind: "branch" as const,
      branch: b.id,
    })),
    ...runs.map((r) => ({
      key: `run-${r.id}`,
      title: r.title,
      subtitle: `Actions #${r.id} · ${r.workflow} · ${r.sha} · ${r.branch} · ${statusLabels[r.status]}`,
      kind: "run" as const,
      selection: { kind: "run" as const, id: r.id },
    })),
  ];
  return term
    ? items.filter((item) =>
        `${item.title} ${item.subtitle}`.toLocaleLowerCase().includes(term),
      )
    : items.filter((item) => item.kind === "pr").slice(0, 4);
}

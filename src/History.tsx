import { useEffect, useRef } from "react";
import { Icon } from "./icons";
import { Avatar, StatusMark } from "./components";
import {
  branches as sampleBranches,
  branchHistory,
  commits as sampleCommits,
  formatDate,
} from "./model";
import type { Branch, BranchId, Commit, Selection } from "./model";

export default function History({
  branch,
  setBranch,
  selection,
  onSelect,
  quiet,
  story,
  setStory,
  data,
  allowUnloadedBranches = false,
}: {
  branch: BranchId | "all";
  setBranch: (b: BranchId | "all") => void;
  selection: Selection | null;
  onSelect: (s: Selection) => void;
  quiet: boolean;
  story: boolean;
  setStory: (s: boolean) => void;
  data?: { branches: Branch[]; commits: Commit[]; hasMore: boolean };
  allowUnloadedBranches?: boolean;
}) {
  const commits = data?.commits ?? sampleCommits;
  const dates = commits.map((c) => c.date).sort();
  const branches = data?.branches ?? sampleBranches;
  const indices = new Map(commits.map((c, i) => [c.id, i]));
  const branchName = (id: string) =>
    branches.find((b) => b.id === id)?.name ?? id;
  const selectedRef = useRef<HTMLButtonElement>(null);
  const visible =
    branch === "all" ? null : branchHistory(branch, branches, commits);
  const rowHeight = quiet ? 68 : story ? 132 : 88;
  const graphWidth = data
    ? Math.max(168, (Math.max(0, ...commits.map((c) => c.lane)) + 1) * 37 + 25)
    : 168;
  const hasBoundary =
    data && commits.some((c) => c.parents.some((id) => !indices.has(id)));
  const coords = (i: number) => ({
    x: 30 + commits[i].lane * 37,
    y: (i + 0.5) * rowHeight,
  });
  const color = (id: string) =>
    branches.find((b) => b.id === id)?.color ??
    ["#277362", "#7d70b4", "#c68b48", "#5687ad", "#a0657c", "#788044"][
      Number(id.replace("lane-", "")) % 6
    ] ??
    "#277362";
  useEffect(() => {
    selectedRef.current?.scrollIntoView({
      block: "nearest",
      behavior: "smooth",
    });
  }, [selection]);
  return (
    <section className="history-panel" aria-label="開発履歴">
      <div className="section-toolbar">
        <div className="section-heading">
          <h2>{story ? "変更のあらすじ" : "履歴の地図"}</h2>
          <span>{commits.length} commits</span>
        </div>
        <div className="view-switch" aria-label="履歴の表示方法">
          <button
            className={!story ? "active" : ""}
            onClick={() => setStory(false)}
            aria-pressed={!story}
          >
            <Icon name="flow" size={15} />
            流れ
          </button>
          <button
            className={story ? "active" : ""}
            onClick={() => setStory(true)}
            aria-pressed={story}
          >
            <Icon name="list" size={15} />
            あらすじ
          </button>
        </div>
      </div>
      <div className="history-controls">
        <div className="select-wrap">
          <Icon name="branch" size={15} />
          <select
            aria-label="ブランチの系譜を強調"
            value={branch}
            onChange={(e) => setBranch(e.target.value as BranchId | "all")}
          >
            <option value="all">すべてのブランチ</option>
            {branches.map((b) => (
              <option
                key={b.id}
                value={b.id}
                disabled={
                  !!data && !allowUnloadedBranches && !indices.has(b.tip)
                }
              >
                {b.name}
              </option>
            ))}
          </select>
          <Icon name="chevron" size={12} />
        </div>
        <span className="history-range">
          {commits.length
            ? `${formatDate(dates[0])} – ${formatDate(dates.at(-1)!)}`
            : "履歴なし"}
        </span>
      </div>
      {branch !== "all" && (
        <div className="branch-focus-note">
          <span style={{ backgroundColor: color(branch) }} />
          <strong>{branchName(branch)}</strong>
          <span>共有する過去も含めて表示</span>
          <button
            className="icon-button"
            aria-label="ブランチの強調を解除"
            onClick={() => setBranch("all")}
          >
            <Icon name="close" size={14} />
          </button>
        </div>
      )}
      <div className="history-scroll">
        {!story && (
          <div className="graph-column-head">
            <div style={data ? { width: graphWidth } : undefined}>
              <span>{data ? "分岐と合流" : "main"}</span>
              {!data && <span>branches</span>}
            </div>
            <span>新しい変更から</span>
          </div>
        )}
        <div
          className={`history-body ${story ? "story-mode" : ""}`}
          style={
            {
              "--row-height": `${rowHeight}px`,
              minWidth:
                data && graphWidth > 200 && !story
                  ? graphWidth + 320
                  : undefined,
            } as React.CSSProperties
          }
        >
          {!story && (
            <svg
              className="commit-graph"
              width={graphWidth}
              style={
                data ? { width: graphWidth, transform: "none" } : undefined
              }
              height={commits.length * rowHeight}
              viewBox={`0 0 ${graphWidth} ${commits.length * rowHeight}`}
              aria-hidden="true"
            >
              {Array.from(
                {
                  length: data
                    ? Math.max(1, ...commits.map((c) => c.lane + 1))
                    : 4,
                },
                (_, i) => 30 + i * 37,
              ).map((x) => (
                <path
                  key={x}
                  d={`M${x} 0V${commits.length * rowHeight}`}
                  stroke="#edf0ee"
                  strokeWidth="1"
                  strokeDasharray="2 7"
                />
              ))}
              {commits.flatMap((c, i) =>
                c.parents.map((parentId) => {
                  const parentIndex = indices.get(parentId);
                  if (parentIndex === undefined) return null;
                  const from = coords(i);
                  const to = coords(parentIndex);
                  const isBranch = c.lane !== commits[parentIndex].lane;
                  const lineColor = color(
                    c.lane === 0 && isBranch
                      ? commits[parentIndex].branch
                      : c.branch,
                  );
                  const focused =
                    !visible || (visible.has(c.id) && visible.has(parentId));
                  return (
                    <path
                      key={`${c.id}-${parentId}`}
                      d={
                        from.x === to.x
                          ? `M${from.x} ${from.y}V${to.y}`
                          : `M${from.x} ${from.y}C${from.x} ${from.y + (to.y - from.y) * 0.58}, ${to.x} ${to.y - (to.y - from.y) * 0.3}, ${to.x} ${to.y}`
                      }
                      fill="none"
                      stroke={lineColor}
                      strokeWidth={2.4}
                      opacity={focused ? 0.75 : 0.12}
                    />
                  );
                }),
              )}
              {commits.map((c, i) => {
                const point = coords(i);
                const selected =
                  selection?.kind === "commit" && selection.id === c.id;
                const focused = !visible || visible.has(c.id);
                return (
                  <g key={c.id} opacity={focused ? 1 : 0.23}>
                    {selected && (
                      <circle
                        cx={point.x}
                        cy={point.y}
                        r="12"
                        fill={color(c.branch)}
                        opacity=".13"
                      />
                    )}
                    <circle
                      cx={point.x}
                      cy={point.y}
                      r={c.parents.length > 1 ? 7 : 5.5}
                      fill={selected ? color(c.branch) : "#fff"}
                      stroke={color(c.branch)}
                      strokeWidth="2.4"
                    />
                    {c.parents.length > 1 && (
                      <circle
                        cx={point.x}
                        cy={point.y}
                        r="2"
                        fill={selected ? "#fff" : color(c.branch)}
                      />
                    )}
                  </g>
                );
              })}
            </svg>
          )}
          {commits.map((c, i) => {
            const selected =
              selection?.kind === "commit" && selection.id === c.id;
            const isTip = branches.some((b) => b.tip === c.id);
            const firstDate = i === 0 || commits[i - 1].date !== c.date;
            return (
              <button
                ref={selected ? selectedRef : undefined}
                className={`commit-row ${selected ? "selected" : ""} ${visible && !visible.has(c.id) ? "dimmed" : ""} ${firstDate ? "new-day" : ""}`}
                key={c.id}
                style={{ height: rowHeight }}
                onClick={() => onSelect({ kind: "commit", id: c.id })}
                aria-pressed={selected}
                aria-label={`${c.title}、${c.sha}、${branchName(c.branch)}`}
              >
                {story ? (
                  <span className="story-marker">
                    <Icon
                      name={c.parents.length > 1 ? "merge" : "commit"}
                      size={19}
                      style={{ color: color(c.branch) }}
                    />
                  </span>
                ) : (
                  <span
                    className="graph-space"
                    style={data ? { width: graphWidth - 2 } : undefined}
                  />
                )}
                <span className="commit-content">
                  <span className="commit-labels">
                    {isTip && (
                      <span
                        className="branch-label"
                        style={{
                          color: color(c.branch),
                          backgroundColor: `${color(c.branch)}0d`,
                        }}
                      >
                        <Icon name="branch" size={11} />
                        {branchName(c.branch)}
                      </span>
                    )}
                    {c.tag && (
                      <span className="tag-label">
                        <Icon name="tag" size={11} />
                        {c.tag}
                      </span>
                    )}
                    {!isTip && c.parents.length > 1 && (
                      <span className="merge-label">
                        <Icon name="merge" size={11} />
                        合流
                      </span>
                    )}
                  </span>
                  <strong>{c.title}</strong>
                  {!quiet && (
                    <span className="commit-meta">
                      <Avatar initials={c.initials} small />
                      <span>{c.author.split(" ")[0]}</span>
                      <code>{c.sha}</code>
                    </span>
                  )}
                  {story && !quiet && (
                    <span className="story-description">{c.description}</span>
                  )}
                </span>
                <span className="commit-end">
                  <span>{firstDate ? formatDate(c.date) : c.time}</span>
                  {c.status && <StatusMark status={c.status} />}
                </span>
              </button>
            );
          })}
        </div>
        <div className="history-beginning">
          <span />
          <Icon name="leaf" size={15} />
          <span>
            {!commits.length
              ? "まだコミットがありません。"
              : data?.hasMore || hasBoundary
                ? "この先の履歴は、まだ読み込まれていません。"
                : "ここから、はじまりました。"}
          </span>
        </div>
      </div>
      <div className="graph-legend">
        <span>
          <i className="legend-line" />
          ブランチ
        </span>
        <span>
          <i className="legend-node" />
          コミット
        </span>
        <span>
          <Icon name="merge" size={13} />
          合流
        </span>
        <span className="legend-hint">変更を選んで、続きを読む</span>
      </div>
    </section>
  );
}

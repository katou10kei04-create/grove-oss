import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import type { GitHubFault, GitHubResult } from "./github-types.ts";
import { Icon } from "./icons";
export function githubTime(value: string | number) {
  if (!Number.isFinite(new Date(value).getTime())) return "時刻未取得";
  return new Date(value).toLocaleString("ja-JP", {
    timeZone: "Asia/Tokyo",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
export function DataState({
  result,
  loading,
  error,
  retry,
  cancel,
}: {
  result: GitHubResult<unknown> | null;
  loading: boolean;
  error: GitHubFault | null;
  retry: () => void;
  cancel?: () => void;
}) {
  const fault = error ?? result?.error;
  const [, tick] = useState(0);
  useEffect(() => {
    if (!fault?.retryAt || fault.retryAt <= Date.now()) return;
    const timer = setTimeout(
      () => tick((n) => n + 1),
      fault.retryAt - Date.now() + 50,
    );
    return () => clearTimeout(timer);
  }, [fault?.retryAt]);
  useEffect(() => {
    if (!result) return;
    const delay = result.fetchedAt + (result.ttlMs ?? 60_000) - Date.now();
    if (delay <= 0) return;
    const timer = setTimeout(() => tick((n) => n + 1), delay + 50);
    return () => clearTimeout(timer);
  }, [result?.fetchedAt, result?.ttlMs]);
  const old =
    result &&
    (!!fault ||
      result.stale ||
      Date.now() - result.fetchedAt > (result.ttlMs ?? 60_000));
  return (
    <div
      className={`github-data-state ${fault ? "has-error" : ""}`}
      role={fault ? "status" : undefined}
    >
      {loading ? (
        <>
          <Icon name="clock" size={13} />
          <span>取得中…</span>
          {cancel && <button onClick={cancel}>中止</button>}
        </>
      ) : result ? (
        <>
          <span className={`source-label ${result.source}`}>
            {result.source === "mock" ? "MOCK" : "GitHub 実データ"}
          </span>
          <span>
            {old ? "古い情報" : "取得済み"} · {githubTime(result.fetchedAt)}
          </span>
          {result.cached && <span>キャッシュ</span>}
        </>
      ) : !fault ? (
        <span>未取得</span>
      ) : null}
      {fault && (
        <div className="github-fetch-error">
          <span>
            {fault.message}
            {fault.retryAt && <> · 復旧目安 {githubTime(fault.retryAt)}</>}
          </span>
          <button
            onClick={retry}
            disabled={!!fault.retryAt && fault.retryAt > Date.now()}
          >
            再試行
          </button>
        </div>
      )}
    </div>
  );
}
export function More({
  next,
  loading,
  onMore,
}: {
  next: number | null | undefined;
  loading: boolean;
  onMore: () => void;
}) {
  return next ? (
    <button
      className="outline-button github-more"
      disabled={loading}
      onClick={onMore}
    >
      {loading ? "取得中…" : "続きを取得する"}
    </button>
  ) : null;
}
const conclusionNames: Record<string, string> = {
  success: "成功",
  failure: "失敗",
  cancelled: "キャンセル",
  timed_out: "時間切れ",
  skipped: "スキップ",
  neutral: "中立",
  action_required: "対応が必要",
  stale: "古い実行",
  startup_failure: "起動失敗",
};
export function RunBadge({
  status,
  conclusion,
}: {
  status: string;
  conclusion: string | null;
}) {
  const label =
    status === "in_progress"
      ? "実行中"
      : ["queued", "waiting", "requested", "pending"].includes(status)
        ? "待機中"
        : status === "completed"
          ? conclusion
            ? (conclusionNames[conclusion] ?? "結果不明")
            : "結果未取得"
          : "状態不明";
  const color =
    status === "in_progress"
      ? "running"
      : conclusion === "success"
        ? "success"
        : [
              "failure",
              "timed_out",
              "startup_failure",
              "action_required",
            ].includes(conclusion ?? "")
          ? "failure"
          : "neutral";
  return (
    <span className={`github-run-badge ${color}`}>
      <Icon
        name={
          color === "success"
            ? "check"
            : color === "failure"
              ? "close"
              : color === "running"
                ? "clock"
                : "minus"
        }
        size={13}
      />
      {label}
    </span>
  );
}
export function BodyText({ children }: { children: ReactNode }) {
  return <div className="github-body-text">{children}</div>;
}

import { useCallback, useEffect, useRef, useState } from "react";
import type { GitHubFault, GitHubResult } from "./github-types.ts";
export class GitHubClientError extends Error {
  fault: GitHubFault;
  constructor(fault: GitHubFault) {
    super(fault.message);
    this.fault = fault;
  }
}
export async function githubRequest<T>(
  route: string,
  input: object = {},
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch(`/api/github/${route}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Grove-Request": "1" },
    body: JSON.stringify(input),
    signal,
  });
  const result = await response.json().catch(() => {
    throw new GitHubClientError({
      code: "SERVER",
      message: "ローカルBackendに接続できません。サーバーを確認してください。",
    });
  });
  if (!response.ok) {
    if (response.status === 401 && typeof window !== "undefined")
      window.dispatchEvent(new Event("grove:github-auth-expired"));
    throw new GitHubClientError(
      result.error ?? { code: "SERVER", message: "取得に失敗しました。" },
    );
  }
  return result;
}
export function unique<T>(values: T[]): T[] {
  const map = new Map<unknown, T>();
  for (const item of values) {
    const v = item as Record<string, unknown>;
    map.set(v.id ?? v.sha ?? v.number ?? v.name ?? JSON.stringify(item), item);
  }
  return [...map.values()];
}
export function useGitHubResource<T>(
  route: string,
  input: Record<string, unknown>,
  enabled = true,
  retainWhenHidden = false,
) {
  const key = JSON.stringify(input);
  const current = `${route}:${key}`;
  const [entry, setEntry] = useState<{
    key: string;
    value: GitHubResult<T>;
  } | null>(null),
    [loading, setLoading] = useState(false),
    [error, setError] = useState<GitHubFault | null>(null);
  const saved = useRef(entry);
  saved.current = entry;
  const result =
    (enabled || retainWhenHidden) && entry?.key === current ? entry.value : null;
  const controller = useRef<AbortController | null>(null),
    scope = useRef("");
  const load = useCallback(
    async (refresh = false, page = 1) => {
      if (!enabled) return;
      controller.current?.abort();
      const request = new AbortController();
      controller.current = request;
      scope.current = current;
      setLoading(true);
      setError(null);
      try {
        const value = await githubRequest<GitHubResult<T>>(
          route,
          { ...JSON.parse(key), refresh, page },
          request.signal,
        );
        if (!request.signal.aborted && scope.current === current)
          setEntry((old) => {
            const previous = old?.key === current ? old.value : null;
            if (page > 1 && previous) {
              let data = value.data;
              if (Array.isArray(previous.data) && Array.isArray(data))
                data = unique([...previous.data, ...data]) as T;
              else if (
                previous.data &&
                data &&
                typeof data === "object" &&
                "files" in data
              ) {
                const old = previous.data as { files?: unknown[] },
                  next = data as { files?: unknown[] };
                data = {
                  ...next,
                  files: unique([...(old.files ?? []), ...(next.files ?? [])]),
                } as T;
              }
              return {
                key: current,
                value: {
                  ...value,
                  data,
                  stale: previous.stale || value.stale,
                  fetchedAt: Math.min(previous.fetchedAt, value.fetchedAt),
                },
              };
            }
            return { key: current, value };
          });
      } catch (error) {
        if (!request.signal.aborted)
          setError(
            error instanceof GitHubClientError
              ? error.fault
              : {
                  code: "NETWORK",
                  message: "通信に失敗しました。手動で再試行してください。",
                },
          );
      } finally {
        if (!request.signal.aborted) setLoading(false);
      }
    },
    [route, key, current, enabled],
  );
  useEffect(() => {
    // Keep just the current history's acquired pages while another view is
    // visible. A changed repo/ref or invalid session still discards them.
    const keep = retainWhenHidden && saved.current?.key === current;
    if (!keep) setEntry(null);
    setError(null);
    setLoading(false);
    if (enabled && !keep) void load();
    return () => controller.current?.abort();
  }, [load, enabled, retainWhenHidden, current]);
  return {
    result,
    loading,
    error,
    reload: () => void load(true),
    more: () => {
      if (result?.nextPage) void load(false, result.nextPage);
    },
    cancel: () => {
      controller.current?.abort();
      setLoading(false);
      setError({ code: "CANCELLED", message: "取得を中止しました。" });
    },
  };
}

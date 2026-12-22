import type {
  GitHubAuth,
  GitHubFault,
  GitHubMode,
  GitHubResult,
  GitHubRepo,
} from "../src/github-types.ts";
import { LocalHttpError } from "./local-http.ts";
import * as normalize from "./github-normalize.ts";
import { createGitHubMock } from "./github-mock.ts";

export type Transport = (url: string, init: RequestInit) => Promise<Response>;
type Options = {
  clientId?: string;
  appSlug?: string;
  allowedRepository?: string;
  expectedAppId?: number;
  liveEnabled?: boolean;
  fetcher?: Transport;
  now?: () => number;
  mockFactory?: (scenario: string) => Transport;
  timeoutMs?: number;
};
type Cached = {
  data: unknown;
  fetchedAt: number;
  nextPage: number | null;
  bytes: number;
  error?: GitHubFault;
};
type Reply = {
  status: number;
  headers: Headers;
  text: string;
  truncated: boolean;
};
const API = "https://api.github.com",
  AUTH = "https://github.com/login";
const tokenNames =
  /\b(?:gh[pousr]_[A-Za-z0-9_]{8,}|github_pat_[A-Za-z0-9_]+)\b/g;
const readPaths =
  /^\/(?:user\/installations(?:\/\d+\/repositories)?|repos\/[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+(?:\/(?:commits(?:\/[a-f0-9]{40,64}(?:\/pulls)?)?|branches|pulls(?:\/\d+(?:\/(?:reviews|comments|commits))?)?|issues\/\d+\/comments|actions\/(?:runs(?:\/\d+\/jobs)?|jobs\/\d+\/logs)))?)$/;
export class GitHubService {
  #options: Options;
  #now: () => number;
  #transport: Transport | null = null;
  #mode: GitHubMode | null = null;
  #phase: GitHubAuth["phase"] = "disconnected";
  #message = "";
  #access = "";
  #refresh = "";
  #expires = 0;
  #refreshExpires = 0;
  #device: {
    secret: string;
    code: string;
    expires: number;
    interval: number;
    next: number;
  } | null = null;
  #generation = 0;
  #controller = new AbortController();
  #polling: symbol | null = null;
  #refreshing: Promise<void> | null = null;
  #expiry: ReturnType<typeof setTimeout> | null = null;
  #cache = new Map<string, Cached>();
  #reads = new Map<string, symbol>();
  #cacheBytes = 0;
  #repos = new Map<string, GitHubRepo>();
  #selected = "";
  #installs = new Set<number>();
  #active = 0;
  #budget: number[] = [];
  #blockedUntil = 0;
  #metrics = this.#emptyMetrics();
  #emptyMetrics() {
    return {
      requests: 0,
      apiRequests: 0,
      authRequests: 0,
      logDownloads: 0,
      receivedBodyBytes: 0,
      elapsedMs: 0,
      maxElapsedMs: 0,
      cacheHits: 0,
      rate: null as null | {
        limit: number;
        remaining: number;
        used: number;
        resetAt: number;
        resource: string;
      },
    };
  }
  constructor(options: Options = {}) {
    if (
      options.allowedRepository &&
      !/^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/.test(options.allowedRepository)
    )
      throw new Error("試験対象リポジトリの設定が正しくありません。");
    if (
      options.expectedAppId !== undefined &&
      (!Number.isSafeInteger(options.expectedAppId) || options.expectedAppId < 1)
    )
      throw new Error("試験対象のApp IDが正しくありません。");
    this.#options = options;
    this.#now = options.now ?? Date.now;
  }
  #liveConfigured() {
    return (
      this.#options.liveEnabled === true && !!this.#options.clientId?.trim()
    );
  }
  diagnostics() {
    const state = this.status();
    return {
      phase: state.phase,
      mode: state.mode,
      authenticated: !!this.#access,
      refreshAvailable: !!this.#refresh,
      pendingDevice: !!this.#device,
      cachedEntries: this.#cache.size,
      cacheBytes: this.#cacheBytes,
      activeRequests: this.#active,
      allowedRepository: this.#options.allowedRepository ?? null,
      ...this.#metrics,
    };
  }
  #assertRepository(repository: string) {
    if (
      this.#mode === "live" &&
      this.#options.allowedRepository &&
      repository.toLowerCase() !== this.#options.allowedRepository.toLowerCase()
    )
      throw new LocalHttpError(
        "REPOSITORY_SCOPE",
        "承認された試験対象のリポジトリだけを読み取れます。",
        403,
      );
  }
  status(): GitHubAuth {
    if (this.#device && this.#now() >= this.#device.expires) {
      this.disconnect();
      this.#phase = "expired";
      this.#message =
        "認証コードの有効期限が切れました。接続をやり直してください。";
    }
    if (this.#access && this.#now() >= this.#expires) {
      this.disconnect();
      this.#phase = "expired";
      this.#message = "トークンの期限が切れました。接続をやり直してください。";
    }
    const slug = this.#options.appSlug;
    return {
      phase: this.#phase,
      mode: this.#mode,
      liveConfigured: this.#liveConfigured(),
      ...(this.#device
        ? {
            code: this.#device.code,
            verificationUri: "https://github.com/login/device",
            expiresAt: this.#device.expires,
            pollAfterMs: Math.max(0, this.#device.next - this.#now()),
          }
        : {}),
      ...(this.#message ? { message: this.#message } : {}),
      ...(slug && /^[a-z0-9-]+$/.test(slug) && this.#liveConfigured()
        ? {
            installationUrl: `https://github.com/apps/${slug}/installations/new`,
          }
        : {}),
      ...(this.#blockedUntil > this.#now()
        ? { retryAt: this.#blockedUntil }
        : {}),
    };
  }
  disconnect() {
    this.#generation++;
    this.#controller.abort();
    this.#controller = new AbortController();
    if (this.#expiry) clearTimeout(this.#expiry);
    this.#expiry = null;
    this.#access = "";
    this.#refresh = "";
    this.#expires = 0;
    this.#refreshExpires = 0;
    this.#device = null;
    this.#cache.clear();
    this.#reads.clear();
    this.#cacheBytes = 0;
    this.#repos.clear();
    this.#installs.clear();
    this.#selected = "";
    this.#phase = "disconnected";
    this.#message = "";
    this.#mode = null;
    this.#transport = null;
    this.#polling = null;
    this.#refreshing = null;
    return this.status();
  }
  dispose() {
    this.disconnect();
  }
  async start(
    mode: unknown,
    scenario: unknown = "success",
    signal?: AbortSignal,
  ) {
    if (mode !== "mock" && mode !== "live")
      throw new LocalHttpError("MODE", "接続方法を選んでください。");
    if (mode === "live" && !this.#liveConfigured())
      throw new LocalHttpError(
        "LIVE_DISABLED",
        "実接続は無効です。App登録と実アカウント利用の承認後に設定してください。",
        409,
      );
    this.disconnect();
    this.#metrics = this.#emptyMetrics();
    this.#mode = mode;
    this.#transport =
      mode === "mock"
        ? (this.#options.mockFactory ?? createGitHubMock)(
            typeof scenario === "string" ? scenario : "success",
          )
        : (this.#options.fetcher ?? fetch);
    const generation = this.#generation;
    try {
      const result = await this.#oauth(
        "/device/code",
        { client_id: this.#clientId() },
        signal,
      );
      if (generation !== this.#generation)
        throw new LocalHttpError(
          "CANCELLED",
          "接続をキャンセルしました。",
          499,
        );
      if (
        typeof result.device_code !== "string" ||
        typeof result.user_code !== "string" ||
        typeof result.expires_in !== "number"
      )
        throw new LocalHttpError(
          "BAD_RESPONSE",
          "認証コードを取得できませんでした。",
          502,
        );
      const interval =
        Math.max(mode === "live" ? 5 : 1, Number(result.interval) || 5) * 1000;
      this.#device = {
        secret: result.device_code,
        code: result.user_code,
        expires: this.#now() + Math.min(result.expires_in, 900) * 1000,
        interval,
        next: this.#now() + interval,
      };
      this.#phase = "pending";
      this.#expiry = setTimeout(
        () => {
          this.disconnect();
          this.#phase = "expired";
          this.#message = "認証コードの有効期限が切れました。";
        },
        Math.min(result.expires_in, 900) * 1000,
      );
      this.#expiry.unref();
      return this.status();
    } catch (error) {
      if (generation === this.#generation) {
        this.disconnect();
        this.#phase = "error";
        this.#message = this.#safeError(error).message;
      }
      throw this.#safeError(error);
    }
  }
  #clientId() {
    return this.#mode === "mock"
      ? "grove-mock-client"
      : this.#options.clientId!.trim();
  }
  async poll(signal?: AbortSignal) {
    this.status();
    if (this.#phase !== "pending" || !this.#device) return this.status();
    if (this.#polling) return this.status();
    if (this.#now() < this.#device.next) return this.status();
    const device = this.#device,
      generation = this.#generation,
      polling = Symbol("device-poll");
    this.#polling = polling;
    device.next = this.#now() + device.interval;
    try {
      const token = await this.#oauth(
        "/oauth/access_token",
        {
          client_id: this.#clientId(),
          device_code: device.secret,
          grant_type: "urn:ietf:params:oauth:grant-type:device_code",
        },
        signal,
      );
      this.status();
      if (
        generation !== this.#generation ||
        this.#phase !== "pending" ||
        this.#device !== device
      )
        return this.status();
      if (token.error === "authorization_pending") return this.status();
      if (token.error === "slow_down") {
        device.interval = Math.max(
          device.interval + 5000,
          Number(token.interval) * 1000 || 0,
        );
        device.next = this.#now() + device.interval;
        return this.status();
      }
      if (token.error) {
        this.disconnect();
        this.#phase =
          token.error === "access_denied"
            ? "denied"
            : token.error === "expired_token" || token.error === "token_expired"
              ? "expired"
              : "error";
        this.#message =
          this.#phase === "denied"
            ? "認証が許可されませんでした。"
            : this.#phase === "expired"
              ? "認証コードの有効期限が切れました。"
              : "認証に失敗しました。AppのDevice Flow設定を確認してください。";
        return this.status();
      }
      this.#setTokens(token);
      this.#device = null;
      return this.status();
    } catch (error) {
      this.status();
      if (
        generation !== this.#generation ||
        this.#phase !== "pending" ||
        this.#device !== device
      )
        return this.status();
      this.disconnect();
      this.#phase = "error";
      this.#message = this.#safeError(error).message;
      throw this.#safeError(error);
    } finally {
      // An old session must not release a newer session's in-flight poll.
      if (this.#polling === polling) this.#polling = null;
    }
  }
  #setTokens(value: Record<string, unknown>) {
    if (
      typeof value.access_token !== "string" ||
      typeof value.expires_in !== "number" ||
      value.expires_in <= 0
    )
      throw new LocalHttpError(
        "TOKEN_FORMAT",
        "有効期限付きのトークンを取得できませんでした。App設定を確認してください。",
        502,
      );
    this.#access = value.access_token;
    this.#expires = this.#now() + Math.min(value.expires_in, 28800) * 1000;
    this.#refresh =
      typeof value.refresh_token === "string" ? value.refresh_token : "";
    this.#refreshExpires =
      this.#now() + (Number(value.refresh_token_expires_in) || 0) * 1000;
    this.#phase = "connected";
    this.#message = "";
    if (this.#expiry) clearTimeout(this.#expiry);
    this.#expiry = setTimeout(
      () => {
        this.disconnect();
        this.#phase = "expired";
        this.#message =
          "認証セッションの期限が切れました。再接続してください。";
      },
      Math.max(1, this.#expires - this.#now()),
    );
    this.#expiry.unref();
  }
  async #credential(signal?: AbortSignal) {
    this.status();
    if (this.#phase !== "connected")
      throw new LocalHttpError(
        "AUTH_REQUIRED",
        "GitHubに接続し直してください。",
        401,
      );
    if (this.#access && this.#expires > this.#now() + 30_000)
      return this.#access;
    if (this.#refresh && this.#refreshExpires > this.#now()) {
      if (!this.#refreshing) {
        const generation = this.#generation;
        this.#refreshing = (async () => {
          try {
            const result = await this.#oauth(
              "/oauth/access_token",
              {
                client_id: this.#clientId(),
                grant_type: "refresh_token",
                refresh_token: this.#refresh,
              },
              signal,
            );
            if (generation !== this.#generation)
              throw new LocalHttpError(
                "CANCELLED",
                "接続が切断されました。",
                499,
              );
            this.#setTokens(result);
          } catch (error) {
            if (generation === this.#generation) {
              this.disconnect();
              this.#phase = "expired";
              this.#message =
                "認証の更新に失敗しました。接続をやり直してください。";
            }
            throw this.#safeError(error);
          } finally {
            if (generation === this.#generation) this.#refreshing = null;
          }
        })();
      }
      await this.#refreshing;
      return this.#access;
    }
    this.disconnect();
    this.#phase = "expired";
    throw new LocalHttpError(
      "AUTH_REQUIRED",
      "GitHubに接続し直してください。",
      401,
    );
  }
  #safeError(error: unknown) {
    return error instanceof LocalHttpError
      ? error
      : new LocalHttpError(
          "NETWORK",
          "GitHubの情報を取得できませんでした。通信状態を確認して、手動で再試行してください。",
          502,
        );
  }
  async #exchange(
    url: string,
    init: RequestInit,
    signal?: AbortSignal,
    log = false,
  ): Promise<Reply> {
    if (!this.#transport)
      throw new LocalHttpError(
        "AUTH_REQUIRED",
        "GitHubに接続してください。",
        401,
      );
    const target = new URL(url),
      auth =
        target.origin === "https://github.com" &&
        ["/login/device/code", "/login/oauth/access_token"].includes(
          target.pathname,
        ) &&
        init.method === "POST";
    const api =
      target.origin === API &&
      init.method === "GET" &&
      readPaths.test(target.pathname);
    const signed =
      log &&
      init.method === "GET" &&
      target.protocol === "https:" &&
      target.hostname.endsWith(".blob.core.windows.net") &&
      !target.username &&
      !target.password &&
      !target.port;
    if (!auth && !api && !signed)
      throw new LocalHttpError(
        "DESTINATION",
        "許可されていない接続先です。",
        403,
      );
    const repository = target.pathname.match(/^\/repos\/([^/]+\/[^/]+)/)?.[1];
    if (repository) this.#assertRepository(repository);
    if (this.#blockedUntil > this.#now())
      throw new LocalHttpError(
        "API_RATE",
        "API制限のため通信を停止しています。表示された時刻以降に更新してください。",
        429,
        this.#blockedUntil,
      );
    this.#budget = this.#budget.filter((time) => time > this.#now() - 60_000);
    if (this.#budget.length >= 60 || this.#active >= 4)
      throw new LocalHttpError(
        "LOCAL_RATE",
        "短時間に要求が集中しました。少し待ってから更新してください。",
        429,
        this.#now() + 5000,
      );
    this.#budget.push(this.#now());
    this.#active++;
    this.#metrics.requests++;
    if (api) this.#metrics.apiRequests++;
    else if (auth) this.#metrics.authRequests++;
    else this.#metrics.logDownloads++;
    const started = performance.now();
    const timeout = new AbortController();
    const timer = setTimeout(
      () => timeout.abort(),
      Math.min(12_000, Math.max(5, this.#options.timeoutMs ?? 12_000)),
    );
    timer.unref();
    const combined = AbortSignal.any([
      this.#controller.signal,
      timeout.signal,
      ...(signal ? [signal] : []),
    ]);
    try {
      const response = await this.#transport(url, {
        ...init,
        signal: combined,
        redirect: "manual",
      });
      if (combined.aborted) throw new Error("aborted");
      if (api && response.headers.has("x-ratelimit-limit")) {
        this.#metrics.rate = {
          limit: Number(response.headers.get("x-ratelimit-limit")),
          remaining: Number(response.headers.get("x-ratelimit-remaining")),
          used: Number(response.headers.get("x-ratelimit-used")),
          resetAt: Number(response.headers.get("x-ratelimit-reset")) * 1000,
          resource: response.headers.get("x-ratelimit-resource") ?? "",
        };
      }
      const max = log ? 256_000 : 2_000_000;
      let total = 0,
        truncated = false;
      const chunks: Uint8Array[] = [];
      if (response.body) {
        const reader = response.body.getReader();
        try {
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            total += value.length;
            this.#metrics.receivedBodyBytes += value.length;
            if (total > max) {
              if (!log) {
                await reader.cancel();
                throw new LocalHttpError(
                  "TOO_LARGE",
                  "取得内容が上限を超えました。",
                  502,
                );
              }
              const remain = max - (total - value.length);
              if (remain > 0) chunks.push(value.slice(0, remain));
              truncated = true;
              await reader.cancel();
              break;
            }
            chunks.push(value);
          }
        } finally {
          reader.releaseLock();
        }
      }
      if (combined.aborted) throw new Error("aborted");
      return {
        status: response.status,
        headers: response.headers,
        text: Buffer.concat(chunks).toString("utf8"),
        truncated,
      };
    } catch (error) {
      if (error instanceof LocalHttpError) throw error;
      if (timeout.signal.aborted)
        throw new LocalHttpError(
          "TIMEOUT",
          "GitHubへの通信がタイムアウトしました。手動で再試行してください。",
          504,
        );
      if (combined.aborted)
        throw new LocalHttpError(
          "CANCELLED",
          "取得をキャンセルしました。",
          499,
        );
      throw this.#safeError(error);
    } finally {
      const elapsed = performance.now() - started;
      this.#metrics.elapsedMs += elapsed;
      this.#metrics.maxElapsedMs = Math.max(this.#metrics.maxElapsedMs, elapsed);
      clearTimeout(timer);
      this.#active--;
    }
  }
  async #oauth(
    path: string,
    body: Record<string, string>,
    signal?: AbortSignal,
  ) {
    const response = await this.#exchange(
      `${AUTH}${path}`,
      {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/x-www-form-urlencoded",
          "User-Agent": "grove-local/0.3",
        },
        body: new URLSearchParams(body).toString(),
      },
      signal,
    );
    this.#check(response);
    try {
      return normalize.row(JSON.parse(response.text));
    } catch (error) {
      if (error instanceof LocalHttpError) throw error;
      throw new LocalHttpError(
        "BAD_RESPONSE",
        "認証応答を読み取れませんでした。",
        502,
      );
    }
  }
  #check(response: Reply) {
    if (response.status >= 200 && response.status < 300) return;
    const remaining = response.headers.get("x-ratelimit-remaining"),
      retry = response.headers.get("retry-after");
    if (
      response.status === 429 ||
      (response.status === 403 &&
        (remaining === "0" ||
          retry ||
          /secondary rate limit/i.test(response.text)))
    ) {
      this.#blockedUntil = Math.max(
        this.#now() + 60_000,
        Number(response.headers.get("x-ratelimit-reset")) * 1000 || 0,
        retry ? this.#now() + (Number(retry) || 60) * 1000 : 0,
      );
      throw new LocalHttpError(
        "API_RATE",
        "GitHubのAPI制限に達しました。復旧時刻まで追加の通信を停止します。",
        429,
        this.#blockedUntil,
      );
    }
    if (response.status === 401) {
      this.disconnect();
      this.#phase = "expired";
      this.#message = "認証が無効になりました。再接続してください。";
      throw new LocalHttpError("AUTH_REQUIRED", this.#message, 401);
    }
    if (response.status === 403)
      throw new LocalHttpError(
        "PERMISSION",
        "読み取り権限がありません。Appの権限、インストール対象、組織の承認を確認してください。",
        403,
      );
    if (response.status === 404)
      throw new LocalHttpError(
        "NOT_FOUND",
        "対象が見つからないか、アクセスできません。インストール対象を確認してください。",
        404,
      );
    throw new LocalHttpError(
      "UPSTREAM",
      "GitHubで取得に失敗しました。取得済みの情報がある場合は古い情報として表示します。",
      502,
    );
  }
  #scrub<T>(value: T): T {
    if (typeof value === "string") {
      let s: string = value;
      for (const secret of [this.#access, this.#refresh, this.#device?.secret])
        if (secret) s = s.split(secret).join("[認証情報を非表示]");
      return s
        .replace(tokenNames, "[認証情報を非表示]")
        .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "")
        .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "") as T;
    }
    if (Array.isArray(value)) return value.map((v) => this.#scrub(v)) as T;
    if (value && typeof value === "object")
      return Object.fromEntries(
        Object.entries(value).map(([k, v]) => [k, this.#scrub(v)]),
      ) as T;
    return value;
  }
  #page(input: Record<string, unknown>) {
    const n = input.page ?? 1;
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > 100)
      throw new LocalHttpError("PAGE", "ページの指定が正しくありません。");
    return n;
  }
  #id(value: unknown) {
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 1)
      throw new LocalHttpError("ID", "対象のIDが正しくありません。");
    return value;
  }
  async #read(
    path: string,
    transform: (raw: unknown) => unknown,
    force: boolean,
    signal?: AbortSignal,
    log = false,
  ): Promise<GitHubResult<unknown>> {
    const generation = this.#generation;
    const token = await this.#credential(signal),
      cached = this.#cache.get(path),
      mode = this.#mode!;
    if (generation !== this.#generation)
      throw new LocalHttpError("CANCELLED", "接続が切り替わりました。", 499);
    const result = (
      c: Cached,
      wasCached: boolean,
      stale = false,
      error?: GitHubFault,
    ): GitHubResult<unknown> => ({
      data: c.data,
      source: mode,
      fetchedAt: c.fetchedAt,
      cached: wasCached,
      stale,
      nextPage: c.nextPage,
      ttlMs: log ? 30_000 : 60_000,
      ...(error ? { error } : {}),
    });
    if (
      !force &&
      cached &&
      this.#now() - cached.fetchedAt < (log ? 30_000 : 60_000)
    ) {
      this.#metrics.cacheHits++;
      return result(cached, true, !!cached.error, cached.error);
    }
    // Requests retain independent cancellation; only the latest may change the cache.
    const request = Symbol(path);
    this.#reads.set(path, request);
    try {
      let response = await this.#exchange(
        `${API}${path}`,
        {
          method: "GET",
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/vnd.github+json",
            "User-Agent": "grove-local/0.3",
            "X-GitHub-Api-Version": "2026-03-10",
          },
        },
        signal,
        log,
      );
      if (log && response.status === 302) {
        const location = response.headers.get("location");
        if (!location)
          throw new LocalHttpError(
            "LOG_URL",
            "ログの取得先を読み取れません。",
            502,
          );
        response = await this.#exchange(
          location,
          { method: "GET", headers: { "User-Agent": "grove-local/0.3" } },
          signal,
          true,
        );
        if (response.status >= 400)
          throw new LocalHttpError(
            "LOG_DOWNLOAD",
            "ログのダウンロードに失敗しました。取得URLの期限が切れた可能性があります。手動で取り直してください。",
            502,
          );
      }
      this.#check(response);
      if (generation !== this.#generation)
        throw new LocalHttpError("CANCELLED", "接続が切り替わりました。", 499);
      let data: unknown;
      try {
        data = this.#scrub(
          log
            ? { text: response.text, truncated: response.truncated }
            : transform(JSON.parse(response.text)),
        );
      } catch (error) {
        if (error instanceof LocalHttpError) throw error;
        throw new LocalHttpError(
          "BAD_RESPONSE",
          "GitHubの応答形式を読み取れませんでした。",
          502,
        );
      }
      const link = response.headers.get("link") ?? "",
        next = link.match(/<([^>]+)>;\s*rel="next"/);
      let nextPage: number | null = null;
      if (next) {
        const u = new URL(next[1]);
        if (
          u.origin !== API ||
          u.pathname !== new URL(`${API}${path}`).pathname
        )
          throw new LocalHttpError(
            "PAGINATION",
            "次のページの指定が正しくありません。",
            502,
          );
        const p = Number(u.searchParams.get("page"));
        if (Number.isInteger(p) && p > 0 && p <= 100) nextPage = p;
      }
      const entry = {
        data,
        fetchedAt: this.#now(),
        nextPage,
        bytes: Buffer.byteLength(JSON.stringify(data)),
      };
      if (this.#reads.get(path) === request) {
        const previous = this.#cache.get(path);
        if (previous) this.#cacheBytes -= previous.bytes;
        this.#cache.delete(path);
        while (
          this.#cache.size >= 64 ||
          this.#cacheBytes + entry.bytes > 8_000_000
        ) {
          const key = this.#cache.keys().next().value;
          if (!key) break;
          this.#cacheBytes -= this.#cache.get(key)!.bytes;
          this.#cache.delete(key);
        }
        this.#cache.set(path, entry);
        this.#cacheBytes += entry.bytes;
      }
      if (response.headers.get("x-ratelimit-remaining") === "0")
        this.#blockedUntil =
          Number(response.headers.get("x-ratelimit-reset")) * 1000 ||
          this.#now() + 60_000;
      return result(entry, false);
    } catch (error) {
      const e = this.#safeError(error);
      if (generation !== this.#generation) throw e;
      if (e.code === "APP_PERMISSIONS") {
        this.disconnect();
        this.#phase = "error";
        this.#message = e.message;
        throw e;
      }
      if (this.#reads.get(path) !== request)
        throw new LocalHttpError("CANCELLED", "新しい取得が開始されました。", 499);
      if (["PERMISSION", "NOT_FOUND", "BAD_RESPONSE"].includes(e.code)) {
        const prefix = path.match(/^\/repos\/[^/]+\/[^/?]+/)?.[0];
        for (const [key, value] of this.#cache)
          if (
            key === path ||
            (e.code === "PERMISSION" &&
              prefix &&
              (key.startsWith(prefix + "/") || key === prefix))
          ) {
            this.#cacheBytes -= value.bytes;
            this.#cache.delete(key);
          }
      }
      if (
        cached &&
        generation === this.#generation &&
        ["NETWORK", "TIMEOUT", "UPSTREAM", "API_RATE", "LOCAL_RATE"].includes(
          e.code,
        )
      ) {
        cached.error = {
          code: e.code,
          message: e.message,
          ...(e.retryAt ? { retryAt: e.retryAt } : {}),
        };
        return result(cached, true, true, cached.error);
      }
      if (log && e.code === "NOT_FOUND")
        throw new LocalHttpError(
          "LOG_UNAVAILABLE",
          "ログがまだ生成されていないか、保存期限を過ぎたか、アクセスできません。",
          404,
        );
      throw e;
    } finally {
      if (this.#reads.get(path) === request) this.#reads.delete(path);
    }
  }
  async read(
    resource: string,
    input: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<GitHubResult<unknown>> {
    // A disconnected tab must reach the existing 401 recovery path, even after
    // disconnect() has cleared its installation/repository selection.
    if (this.status().phase !== "connected")
      throw new LocalHttpError("AUTH_REQUIRED", "GitHubに接続し直してください。", 401);
    const page = this.#page(input),
      force = input.refresh === true,
      list = `per_page=30&page=${page}`;
    if (resource === "installations") {
      const r = await this.#read(
        `/user/installations?${list}`,
        (raw) =>
          normalize.rows(normalize.row(raw).installations)
            .filter((item) => {
              if (this.#mode !== "live" || !this.#options.expectedAppId) return true;
              const installation = normalize.row(item);
              const owner = normalize.row(installation.account).login;
              if (
                installation.app_id !== this.#options.expectedAppId ||
                owner !== this.#options.allowedRepository?.split("/")[0]
              ) return false;
              const permissions = normalize.row(installation.permissions);
              if (
                installation.repository_selection !== "selected" ||
                ["metadata", "contents", "pull_requests", "actions"].some(
                  (key) => permissions[key] !== "read",
                ) ||
                Object.values(permissions).some(
                  (value) => value === "write" || value === "admin",
                )
              )
                throw new LocalHttpError(
                  "APP_PERMISSIONS",
                  "Appのインストール対象または読み取り権限が試験設定と一致しません。通信を停止して設定を確認してください。",
                  403,
                );
              return true;
            })
            .map(normalize.installation),
        force,
        signal,
      );
      for (const i of r.data as { id: number; suspended: boolean }[])
        if (!i.suspended) this.#installs.add(i.id);
      return r;
    }
    if (resource === "repositories") {
      const id = this.#id(input.installationId);
      if (!this.#installs.has(id))
        throw new LocalHttpError(
          "INSTALLATION",
          "取得済みのインストールを選んでください。",
          403,
        );
      const r = await this.#read(
        `/user/installations/${id}/repositories?${list}`,
        (raw) =>
          normalize
            .rows(normalize.row(raw).repositories)
            .map(normalize.repository)
            .filter((repo) =>
              this.#mode !== "live" ||
              !this.#options.allowedRepository ||
              repo.fullName.toLowerCase() === this.#options.allowedRepository.toLowerCase(),
            ),
        force,
        signal,
      );
      for (const repo of r.data as GitHubRepo[])
        if (/^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/.test(repo.fullName))
          this.#repos.set(repo.fullName, repo);
      return r;
    }
    if (resource === "open") {
      if (typeof input.repository === "string") this.#assertRepository(input.repository);
      if (
        typeof input.repository !== "string" ||
        !this.#repos.has(input.repository)
      )
        throw new LocalHttpError(
          "REPOSITORY",
          "インストール対象の一覧からリポジトリを選んでください。",
          403,
        );
      const r = await this.#read(
        `/repos/${input.repository}`,
        normalize.repository,
        force,
        signal,
      );
      this.#selected = input.repository;
      return r;
    }
    const selected =
      typeof input.repository === "string" ? input.repository : this.#selected;
    if (selected) this.#assertRepository(selected);
    if (!selected || !this.#repos.has(selected))
      throw new LocalHttpError(
        "REPOSITORY",
        "リポジトリを選んでください。",
        409,
      );
    const base = `/repos/${selected}`;
    const number = () => this.#id(input.number);
    const sha = () => {
      if (typeof input.sha !== "string" || !/^[a-f0-9]{40,64}$/.test(input.sha))
        throw new LocalHttpError("SHA", "コミットを指定してください。");
      return input.sha;
    };
    switch (resource) {
      case "branches":
        return this.#read(
          `${base}/branches?${list}`,
          (r) => normalize.rows(r).map(normalize.branch),
          force,
          signal,
        );
      case "commits": {
        const ref = typeof input.ref === "string" ? input.ref : "";
        if (ref.length > 256)
          throw new LocalHttpError("REF", "ブランチ名が長すぎます。");
        return this.#read(
          `${base}/commits?${list}${ref ? `&sha=${encodeURIComponent(ref)}` : ""}`,
          (r) => normalize.rows(r).map(normalize.commit),
          force,
          signal,
        );
      }
      case "commit":
        return this.#read(
          `${base}/commits/${sha()}?${list}`,
          normalize.commit,
          force,
          signal,
        );
      case "commitPulls":
        return this.#read(
          `${base}/commits/${sha()}/pulls?${list}`,
          (r) => normalize.rows(r).map(normalize.pull),
          force,
          signal,
        );
      case "pulls":
        return this.#read(
          `${base}/pulls?state=all&sort=updated&direction=desc&${list}`,
          (r) => normalize.rows(r).map(normalize.pull),
          force,
          signal,
        );
      case "pull":
        return this.#read(
          `${base}/pulls/${number()}`,
          normalize.pull,
          force,
          signal,
        );
      case "reviews":
        return this.#read(
          `${base}/pulls/${number()}/reviews?${list}`,
          (r) => normalize.rows(r).map(normalize.review),
          force,
          signal,
        );
      case "comments":
        return this.#read(
          `${base}/issues/${number()}/comments?${list}`,
          (r) => normalize.rows(r).map(normalize.comment),
          force,
          signal,
        );
      case "reviewComments":
        return this.#read(
          `${base}/pulls/${number()}/comments?${list}`,
          (r) => normalize.rows(r).map(normalize.comment),
          force,
          signal,
        );
      case "prCommits":
        return this.#read(
          `${base}/pulls/${number()}/commits?${list}`,
          (r) => normalize.rows(r).map(normalize.commit),
          force,
          signal,
        );
      case "runs":
        return this.#read(
          `${base}/actions/runs?${list}${input.sha ? `&head_sha=${sha()}` : ""}`,
          (r) =>
            normalize.rows(normalize.row(r).workflow_runs).map(normalize.run),
          force,
          signal,
        );
      case "jobs":
        return this.#read(
          `${base}/actions/runs/${this.#id(input.runId)}/jobs?${list}`,
          (r) => normalize.rows(normalize.row(r).jobs).map(normalize.job),
          force,
          signal,
        );
      case "log":
        return this.#read(
          `${base}/actions/jobs/${this.#id(input.jobId)}/logs`,
          (r) => r,
          force,
          signal,
          true,
        );
      default:
        throw new LocalHttpError(
          "RESOURCE",
          "この読み取りには対応していません。",
          404,
        );
    }
  }
}

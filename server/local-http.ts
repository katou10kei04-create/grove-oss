import type { IncomingMessage, ServerResponse } from "node:http";
export class LocalHttpError extends Error {
  code: string;
  status: number;
  retryAt?: number;
  constructor(code: string, message: string, status = 400, retryAt?: number) {
    super(message);
    this.code = code;
    this.status = status;
    this.retryAt = retryAt;
  }
}
export function jsonMiddleware(
  prefix: string,
  handler: (
    route: string,
    input: Record<string, unknown>,
    signal: AbortSignal,
  ) => Promise<unknown>,
) {
  return async (
    req: IncomingMessage,
    res: ServerResponse,
    next: () => void,
  ) => {
    const route = req.url?.split("?")[0] ?? "";
    if (!route.startsWith(prefix)) return next();
    const controller = new AbortController();
    res.on("close", () => {
      if (!res.writableEnded) controller.abort();
    });
    const send = (status: number, value: unknown) => {
      if (res.destroyed) return;
      res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(JSON.stringify(value));
    };
    const host = req.headers.host ?? "",
      peer = req.socket.remoteAddress ?? "";
    if (
      !/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(host) ||
      !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(peer)
    )
      return send(403, {
        error: {
          code: "LOCAL_ONLY",
          message: "ローカルからのアクセスだけを受け付けます。",
        },
      });
    if (req.headers.origin && req.headers.origin !== `http://${host}`)
      return send(403, {
        error: {
          code: "ORIGIN",
          message: "この画面からリクエストしてください。",
        },
      });
    if (req.method !== "POST")
      return send(405, {
        error: { code: "METHOD", message: "この操作には対応していません。" },
      });
    if (
      req.headers["x-grove-request"] !== "1" ||
      !req.headers["content-type"]?.startsWith("application/json")
    )
      return send(403, {
        error: {
          code: "REQUEST",
          message: "この画面からリクエストしてください。",
        },
      });
    const timeout = setTimeout(() => {
      controller.abort();
      send(408, {
        error: {
          code: "TIMEOUT",
          message: "リクエストがタイムアウトしました。",
        },
      });
    }, 20_000);
    timeout.unref();
    try {
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) {
        size += Buffer.byteLength(chunk);
        if (size > 32_768)
          throw new LocalHttpError(
            "TOO_LARGE",
            "リクエストが大きすぎます。",
            413,
          );
        chunks.push(Buffer.from(chunk));
      }
      let input: Record<string, unknown>;
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
          throw new Error();
        input = parsed;
      } catch {
        throw new LocalHttpError("JSON", "リクエストを読み取れません。");
      }
      const result = await handler(
        route.slice(prefix.length),
        input,
        controller.signal,
      );
      if (!controller.signal.aborted) send(200, result);
    } catch (error) {
      if (!controller.signal.aborted) {
        const e =
          error instanceof LocalHttpError
            ? error
            : new LocalHttpError("INTERNAL", "取得中に問題が起きました。", 500);
        send(e.status, {
          error: {
            code: e.code,
            message: e.message,
            ...(e.retryAt ? { retryAt: e.retryAt } : {}),
          },
        });
      }
    } finally {
      clearTimeout(timeout);
    }
  };
}

import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import {
  GitReadError,
  GitDiffSizeError,
  readCommitFiles,
  readPatch,
  readRepository,
} from "./git.ts";

export function gitMiddleware(defaultPath: string) {
  const repositories = new Map<string, string>();
  return async (
    req: IncomingMessage,
    res: ServerResponse,
    next: () => void,
  ) => {
    const route = req.url?.split("?")[0];
    if (!route?.startsWith("/api/git/")) return next();
    const send = (status: number, value: unknown) => {
      res.writeHead(status, {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(JSON.stringify(value));
    };
    const host = req.headers.host ?? "";
    if (!/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(host))
      return send(403, { error: "ローカルからのアクセスだけを受け付けます。" });
    if (req.headers.origin && req.headers.origin !== `http://${host}`)
      return send(403, { error: "この画面からリクエストしてください。" });
    if (req.method !== "POST")
      return send(405, { error: "POSTのみ使用できます。" });
    if (
      req.headers["x-grove-request"] !== "1" ||
      !req.headers["content-type"]?.startsWith("application/json")
    )
      return send(403, { error: "この画面からリクエストしてください。" });
    try {
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) {
        size += Buffer.byteLength(chunk);
        if (size > 16_384)
          return send(413, { error: "リクエストが大きすぎます。" });
        chunks.push(Buffer.from(chunk));
      }
      const body = Buffer.concat(chunks).toString("utf8");
      let input: Record<string, unknown>;
      try {
        input = JSON.parse(body);
        if (!input || typeof input !== "object" || Array.isArray(input))
          throw new Error();
      } catch {
        return send(400, { error: "リクエストの形式が正しくありません。" });
      }
      if (route === "/api/git/open") {
        if (
          input.path !== undefined &&
          (typeof input.path !== "string" || input.path.length > 4096)
        )
          return send(400, { error: "フォルダのパスが正しくありません。" });
        const limit =
          typeof input.limit === "number" && Number.isInteger(input.limit)
            ? Math.max(1, Math.min(input.limit, 1000))
            : 200;
        const id =
          typeof input.repositoryId === "string" &&
          repositories.has(input.repositoryId)
            ? input.repositoryId
            : randomUUID();
        const path =
          typeof input.path === "string" && input.path.trim()
            ? input.path.trim()
            : (repositories.get(id) ?? defaultPath);
        const repository = await readRepository(path, id, limit);
        if (repositories.size >= 32 && !repositories.has(id))
          repositories.delete(repositories.keys().next().value!);
        repositories.set(id, repository.path);
        return send(200, repository);
      }
      const path =
        typeof input.repositoryId === "string"
          ? repositories.get(input.repositoryId)
          : undefined;
      if (!path)
        return send(409, {
          error: "接続が切れました。リポジトリを開き直してください。",
        });
      if (typeof input.sha !== "string")
        return send(400, { error: "コミットを指定してください。" });
      if (route === "/api/git/files")
        return send(200, await readCommitFiles(path, input.sha));
      if (route === "/api/git/patch" && typeof input.file === "string")
        return send(200, await readPatch(path, input.sha, input.file));
      send(404, { error: "この操作には対応していません。" });
    } catch (error) {
      send(error instanceof GitReadError ? 422 : 500, {
        ...(error instanceof GitDiffSizeError ? { code: "DIFF_TOO_LARGE" } : {}),
        error:
          error instanceof GitReadError
            ? error.message
            : "読み取り中に問題が起きました。もう一度お試しください。",
      });
    }
  };
}

export function localGitPlugin(): Plugin {
  return {
    name: "grove-local-git",
    configureServer(server) {
      server.middlewares.use(gitMiddleware(server.config.root));
    },
    configurePreviewServer(server) {
      server.middlewares.use(gitMiddleware(server.config.root));
    },
  };
}

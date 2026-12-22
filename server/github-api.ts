import type { Plugin } from "vite";
import { GitHubService } from "./github.ts";
import { jsonMiddleware, LocalHttpError } from "./local-http.ts";
export function assertLoopbackHost(host: unknown) {
  if (
    host !== undefined &&
    host !== false &&
    !["127.0.0.1", "localhost", "::1"].includes(String(host))
  )
    throw new Error("groveのBackendはループバックアドレスで起動してください。");
}
export function githubMiddleware(service: GitHubService) {
  return jsonMiddleware("/api/github/", async (route, input, signal) => {
    switch (route) {
      case "status":
        return service.status();
      case "diagnostics":
        return service.diagnostics();
      case "start":
        return service.start(input.mode, input.scenario, signal);
      case "poll":
        return service.poll(signal);
      case "disconnect":
        return service.disconnect();
      default:
        if (
          ![
            "installations",
            "repositories",
            "open",
            "branches",
            "commits",
            "commit",
            "commitPulls",
            "pulls",
            "pull",
            "reviews",
            "comments",
            "reviewComments",
            "prCommits",
            "runs",
            "jobs",
            "log",
          ].includes(route)
        )
          throw new LocalHttpError(
            "READ_ONLY",
            "この読み取りには対応していません。",
            404,
          );
        return service.read(route, input, signal);
    }
  });
}
export function githubPlugin(config: {
  liveEnabled?: boolean;
  clientId?: string;
  appSlug?: string;
  allowedRepository?: string;
  expectedAppId?: number;
}): Plugin {
  return {
    name: "grove-github",
    configureServer(server) {
      assertLoopbackHost(server.config.server.host);
      const service = new GitHubService(config);
      server.middlewares.use(githubMiddleware(service));
      server.httpServer?.once("close", () => service.dispose());
    },
    configurePreviewServer(server) {
      assertLoopbackHost(server.config.preview.host);
      const service = new GitHubService(config);
      server.middlewares.use(githubMiddleware(service));
      server.httpServer.once("close", () => service.dispose());
    },
  };
}

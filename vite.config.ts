import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { localGitPlugin } from "./server/git-api.ts";
import { githubPlugin } from "./server/github-api.ts";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "GROVE_");
  return {
    plugins: [
      react(),
      localGitPlugin(),
      githubPlugin({
        liveEnabled: env.GROVE_GITHUB_LIVE_ENABLED === "true",
        clientId: env.GROVE_GITHUB_CLIENT_ID,
        appSlug: env.GROVE_GITHUB_APP_SLUG,
        allowedRepository: env.GROVE_GITHUB_ALLOWED_REPOSITORY,
        expectedAppId: env.GROVE_GITHUB_APP_ID
          ? Number(env.GROVE_GITHUB_APP_ID)
          : undefined,
      }),
    ],
    server: { host: "127.0.0.1", port: 5173, strictPort: true, cors: false },
    preview: { host: "127.0.0.1", cors: false },
  };
});

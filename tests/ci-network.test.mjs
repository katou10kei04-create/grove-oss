import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

test("CI blocks external fetch before transport and allows local API tests without redirects", () => {
  const output = execFileSync(process.execPath, ["--input-type=module", "-e", `
    import assert from "node:assert/strict";
    let calls = 0;
    globalThis.fetch = async (_input, init) => {
      calls++;
      assert.equal(init.redirect, "error");
      return new Response("local");
    };
    await import("./tests/ci-network-guard.mjs");
    for (const url of ["https://api.github.com/user", "https://github.com/login/device/code", "file:///tmp/data"]) {
      await assert.rejects(() => fetch(url), error => error.code === "GROVE_CI_NETWORK_DENIED");
    }
    assert.equal(calls, 0);
    await fetch("http://127.0.0.1:1234/api/test");
    assert.equal(calls, 1);
    console.log("guard verified without external transport");
  `], {
    encoding: "utf8",
    env: { ...process.env, NODE_OPTIONS: "" },
  });
  assert.match(output, /guard verified without external transport/);
});

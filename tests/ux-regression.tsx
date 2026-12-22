import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { useDetailFocus, useMobileMenuFocus } from "../src/explorer-focus.ts";
import { useGitHubResource } from "../src/github-client.ts";
import App from "../src/App.tsx";
import "../src/styles.css";
import "../src/local.css";
import "../src/github.css";

// Run in a real browser without adding a DOM emulator or browser dependency.
// Results remain visible; any failure also rejects the test promise.
const fixture = document.getElementById("fixture")!;
const results = document.getElementById("results")!;
let root = createRoot(fixture);
const assert = (value: unknown, message: string) => {
  if (!value) throw new Error(message);
};
const settle = async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => requestAnimationFrame(resolve));
};
const waitFor = async (condition: () => boolean) => {
  const deadline = performance.now() + 5000;
  while (!condition() && performance.now() < deadline) await settle();
  assert(condition(), "Timed out waiting for the rendered result");
};
const find = (id: string) => document.getElementById(id)!;
const press = (target: EventTarget, key: string, ctrlKey = false) => flushSync(() => {
  target.dispatchEvent(new KeyboardEvent("keydown", { key, ctrlKey, bubbles: true }));
});
function searchActualApp(sameSelection: boolean) {
  flushSync(() => root.render(<StrictMode><App key={String(sameSelection)} /></StrictMode>));
  if (sameSelection) {
    flushSync(() => fixture.querySelector<HTMLButtonElement>(".commit-row")!.click());
  } else {
    flushSync(() => fixture.querySelector<HTMLButtonElement>('[aria-label="詳細を閉じる"]')?.click());
  }
  const opener = fixture.querySelector<HTMLButtonElement>('[aria-label="ワークスペースを検索"]')!;
  fixture.querySelector<HTMLButtonElement>(".commit-row")!.focus();
  press(window, "k", true);
  const input = fixture.querySelector<HTMLInputElement>('.search-modal input')!;
  assert(input && document.activeElement === input, "Actual SearchDialog did not open via Ctrl+K");
  flushSync(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, sameSelection ? "a8f32e1" : "#41");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const result = fixture.querySelector(".search-result");
  assert(result?.textContent?.includes(sameSelection ? "a8f32e1" : "#41") &&
    result.querySelector(".result-type")?.textContent === (sameSelection ? "コミット" : "PR"),
    "Actual search did not put the matching result first");
  return { input, opener };
}
const run = async (name: string, test: () => void | Promise<void>) => {
  const item = document.createElement("li");
  try {
    await test();
    item.textContent = `PASS: ${name}`;
  } catch (error) {
    item.textContent = `FAIL: ${name}: ${String(error)}`;
    item.dataset.failed = "true";
  }
  results.append(item);
};
function Panel({ id, close, next }: { id: string; close: () => void; next: () => void }) {
  const panel = useDetailFocus(id);
  return <aside id="pane" ref={panel} tabIndex={-1} aria-label="テストの詳細">
    <div key={id}>
      <button id="close" onClick={close}>閉じる</button>
      <button id="next" onClick={next}>関連する詳細</button>
    </div>
  </aside>;
}
function FocusFixture() {
  const [detail, setDetail] = useState("");
  return <><button id="origin" onClick={() => setDetail("a")}>詳細を開く</button>
    <button id="other">次の行</button>
    {detail && <Panel id={detail} close={() => setDetail("")} next={() => setDetail("b")} />}</>;
}
function MenuFixture() {
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState(false);
  const { menu, button } = useMobileMenuFocus(open);
  return <main className="app-shell" tabIndex={-1}><button id="toggle" className="mobile-menu" ref={button} onClick={() => setOpen(!open)}>メニュー</button>
    <aside ref={menu} className={`sidebar ${open ? "mobile-open" : ""}`}>
      <button id="menu-item" onClick={() => setOpen(false)}>閉じる</button>
      <button id="menu-detail" onClick={() => { setOpen(false); setDetail(true); }}>詳細へ</button>
    </aside>
    {detail && <Panel id="menu" close={() => setDetail(false)} next={() => {}} />}
  </main>;
}

type Input = { repository: string; refName: string; enabled: boolean; valid: boolean };
function ResourceFixture({ repository, refName, enabled, valid }: Input) {
  const resource = useGitHubResource<{ sha: string }[]>(
    "commits", { repository, ref: refName }, enabled, valid,
  );
  return <><output id="data">{JSON.stringify(resource.result)}</output>
    <button id="more" onClick={resource.more}>More</button></>;
}
const render = (input: Input) => flushSync(() => root.render(<ResourceFixture {...input} />));
const value = () => JSON.parse(find("data").textContent!) as null | {
  data: { sha: string }[]; nextPage: number | null; fetchedAt: number; stale: boolean;
};
const originalFetch = window.fetch;
const calls: { repository: string; ref: string; page: number }[] = [];
let release: (() => void) | undefined;
window.fetch = async (url, options) => {
  if (String(url) !== "/api/github/commits") throw new Error("Unexpected test transport");
  const input = JSON.parse(String(options?.body));
  calls.push(input);
  if (input.repository === "late") await new Promise<void>((resolve) => { release = resolve; });
  const count = input.page === 2 ? 4 : 7;
  return Response.json({
    data: Array.from({ length: count }, (_, i) => ({ sha: `${input.repository}:${input.ref}:${input.page}:${i}` })),
    source: "mock", fetchedAt: 1, cached: false, stale: false, ttlMs: 60_000,
    nextPage: input.page === 1 ? 2 : null,
  });
};

async function main() {
  await run("A-1 keyboard detail entry, close return, and no focus trap", async () => {
    flushSync(() => root.render(<FocusFixture />));
    find("origin").focus();
    assert(find("origin").matches(":focus-visible"), "Keyboard focus indicator is required");
    flushSync(() => find("origin").click());
    assert(document.activeElement === find("pane"), "Detail did not receive focus");
    find("other").focus();
    assert(document.activeElement === find("other"), "Non-modal detail trapped focus");
    find("close").focus();
    flushSync(() => find("close").click());
    assert(document.activeElement === find("origin"), "Close did not restore origin");
  });
  await run("A-2 mobile menu hides closed controls and restores opener", async () => {
    flushSync(() => root.render(<MenuFixture />));
    const narrow = matchMedia("(max-width: 650px)").matches;
    assert(getComputedStyle(find("menu-item")).visibility === (narrow ? "hidden" : "visible"), "Closed visibility differs from breakpoint");
    flushSync(() => find("toggle").click());
    if (narrow) assert(document.activeElement === find("menu-item"), "Open menu did not receive focus");
    assert(getComputedStyle(find("menu-item")).visibility === "visible", "Open menu is hidden");
    flushSync(() => find("menu-item").click());
    if (narrow) assert(document.activeElement === find("toggle"), "Closed menu did not return focus");
  });
  await run("A-1 keyboard navigation between details keeps a usable focus and origin", async () => {
    flushSync(() => root.render(<FocusFixture />));
    find("origin").focus();
    flushSync(() => find("origin").click());
    find("next").focus();
    find("next").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    flushSync(() => find("next").click());
    assert(document.activeElement === find("pane"), "Changing detail content lost keyboard focus");
    find("close").focus();
    flushSync(() => find("close").click());
    assert(document.activeElement === find("origin"), "Detail navigation lost the original row");
  });
  await run("A-2 closing a menu does not override focus entering a detail", async () => {
    flushSync(() => root.render(<MenuFixture />));
    flushSync(() => find("toggle").click());
    find("menu-detail").focus();
    flushSync(() => find("menu-detail").click());
    assert(document.activeElement === find("pane"), "Menu close stole detail focus");
    find("close").focus();
    flushSync(() => find("close").click());
    const narrow = matchMedia("(max-width: 650px)").matches;
    assert(document.activeElement === find(narrow ? "toggle" : "menu-detail"), "Returned to a hidden menu item");
  });
  for (const sameSelection of [false, true]) {
    await run(`A-1 actual Ctrl+K / Enter search: ${sameSelection ? "same detail" : "new detail"} and stable return`, async () => {
      const { input, opener } = searchActualApp(sameSelection);
      press(input, "Enter");
      assert(!fixture.querySelector(".search-modal"), "Search dialog remained open");
      const pane = fixture.querySelector<HTMLElement>(".detail-panel")!;
      assert(pane && document.activeElement === pane, `Search detail focus is ${document.activeElement?.tagName}, expected detail`);
      const close = pane.querySelector<HTMLButtonElement>('[aria-label="詳細を閉じる"]')!;
      close.focus();
      flushSync(() => close.click());
      assert(opener.isConnected && document.activeElement === opener, "Search detail did not return to the existing search button");
    });
  }
  await run("A-1 actual mouse search selection keeps content and stable return", async () => {
    const { opener } = searchActualApp(false);
    const result = fixture.querySelector<HTMLButtonElement>(".search-result")!;
    flushSync(() => result.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 })));
    assert(!fixture.querySelector(".search-modal"), "Mouse selection did not close search");
    const pane = fixture.querySelector<HTMLElement>(".detail-panel")!;
    assert(pane?.textContent?.includes("#41"), "Mouse selection opened the wrong detail");
    assert(document.activeElement === opener, "Mouse selection lost its stable focus return");
    const close = pane.querySelector<HTMLButtonElement>('[aria-label="詳細を閉じる"]')!;
    close.focus();
    flushSync(() => close.click());
    assert(document.activeElement === opener, "Mouse detail close did not restore search button");
  });
  root.unmount();
  root = createRoot(fixture);
  const input: Input = { repository: "repo-a", refName: "main", enabled: true, valid: true };
  await run("B-1 acquired history survives hide/show without transport", async () => {
    render(input); await waitFor(() => value()?.data.length === 7);
    assert(value()?.data.length === 7, "Initial count is not 7");
    flushSync(() => find("more").click()); await waitFor(() => value()?.data.length === 11);
    assert(value()?.data.length === 11 && value()?.nextPage === null, "Second page did not merge to 11");
    const count = calls.length;
    render({ ...input, enabled: false }); await settle();
    render(input); await settle();
    assert(value()?.data.length === 11 && calls.length === count, "View round-trip lost pages or fetched again");
    assert(value()?.fetchedAt === 1, "Retention reset freshness metadata");
  });
  await run("B-1 ref and repository changes discard old pages", async () => {
    render({ ...input, refName: "feature" });
    assert(value() === null, "Old ref leaked before the effect");
    await waitFor(() => !!value()?.data[0].sha.includes(":feature:"));
    assert(value()?.data.length === 7 && value()?.data[0].sha.includes(":feature:"), "Ref did not reload");
    render({ ...input, repository: "repo-b" });
    assert(value() === null, "Old repository leaked before the effect");
    await waitFor(() => !!value()?.data[0].sha.startsWith("repo-b:"));
    assert(value()?.data[0].sha.startsWith("repo-b:"), "Repository did not reload");
  });
  await run("B-1 disconnect/auth invalidation clears retention before reconnect", async () => {
    render({ ...input, enabled: false, valid: false }); await settle();
    assert(value() === null, "Invalid session retained data");
    const count = calls.length;
    render(input); await waitFor(() => value()?.data.length === 7);
    assert(value()?.data.length === 7 && calls.length === count + 1, "Reconnect reused old session pages");
  });
  await run("B-1 late response cannot enter a new scope", async () => {
    render({ ...input, repository: "late" }); await settle();
    assert(release, "Deferred request was not started");
    render(input); await waitFor(() => !!value()?.data[0].sha.startsWith("repo-a:"));
    release!(); await settle();
    assert(value()?.data[0].sha.startsWith("repo-a:"), "Late old-scope response replaced current data");
  });
  await run("B-1 late response cannot restore a disconnected session", async () => {
    release = undefined;
    render({ ...input, repository: "late" }); await settle();
    render({ ...input, repository: "late", enabled: false, valid: false });
    release!(); await settle();
    assert(value() === null, "Late response restored disconnected data");
  });
  await run("B-1 unmount does not share history with another workspace", async () => {
    render(input); await waitFor(() => value()?.data.length === 7);
    flushSync(() => find("more").click()); await waitFor(() => value()?.data.length === 11);
    root.unmount(); root = createRoot(fixture);
    render(input); await waitFor(() => value()?.data.length === 7);
    assert(value()?.data.length === 7, "Another workspace inherited retained pages");
  });
  window.fetch = originalFetch;
  root.unmount();
  const failures = results.querySelectorAll("[data-failed]").length;
  document.title = `grove UX: ${results.children.length - failures} passed, ${failures} failed`;
  document.body.dataset.complete = "true";
  if (failures) throw new Error(`${failures} UX regression tests failed`);
}
void main().finally(() => { window.fetch = originalFetch; });

// Loaded only by the CI test step. Install/build keep their normal networking.
const originalFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (
    !["http:", "https:"].includes(url.protocol) ||
    !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) ||
    url.username || url.password
  ) {
    const error = new Error("CI tests must use mocks for external requests.");
    error.code = "GROVE_CI_NETWORK_DENIED";
    throw error;
  }
  // A local test endpoint must not redirect the request onto the internet.
  return originalFetch(input, { ...init, redirect: "error" });
};

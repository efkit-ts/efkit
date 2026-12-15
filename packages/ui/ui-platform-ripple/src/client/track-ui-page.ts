import { rippleRpcPath } from "../lib/ripple-rpc-path.js";
import { uiPageHeader } from "../lib/ui-page-header.js";

/** Tags Ripple's server-function calls with the page the browser is on; returns what restores fetch. */
export function trackUiPage(fetcher: typeof globalThis.fetch = globalThis.fetch): () => void {
  const tagged: typeof globalThis.fetch = (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!url.startsWith(rippleRpcPath)) {
      return fetcher(input, init);
    }
    const headers = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined),
    );
    headers.set(uiPageHeader, globalThis.location.pathname);
    return fetcher(input, { ...init, headers });
  };
  globalThis.fetch = tagged;
  return () => {
    globalThis.fetch = fetcher;
  };
}

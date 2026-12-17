import { callsPath, pageHeader, refreshHeader } from "@efkit/ui-platform";

/**
 * Tags the calls of `useServerAction` with the page the browser is on; returns what restores
 * fetch. Other requests pass through. An action that called `refresh` has its answer held until
 * `refresh` has shown the page again, so what the action changed and what the page shows agree
 * when the call settles.
 */
export function trackPage(
  fetcher: typeof globalThis.fetch = globalThis.fetch,
  refresh?: () => Promise<void>,
): () => void {
  const tagged: typeof globalThis.fetch = (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!url.startsWith(callsPath)) {
      return fetcher(input, init);
    }
    const headers = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined),
    );
    headers.set(pageHeader, globalThis.location.pathname);
    return fetcher(input, { ...init, headers }).then(async (response) => {
      if (response.headers.has(refreshHeader)) {
        await refresh?.();
      }
      return response;
    });
  };
  globalThis.fetch = tagged;
  return () => {
    globalThis.fetch = fetcher;
  };
}

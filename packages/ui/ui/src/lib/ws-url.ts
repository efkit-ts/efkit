/** Resolves a WebSocket endpoint, turning http(s) into ws(s) and relative paths against the page. */
export function resolveWsUrl(url: string | URL | undefined): string {
  const input = url ?? "/ws";
  const base = typeof window === "undefined" ? undefined : window.location.href;
  const parsed = input instanceof URL ? new URL(input.href) : new URL(input, base);
  if (parsed.protocol === "http:") {
    parsed.protocol = "ws:";
  } else if (parsed.protocol === "https:") {
    parsed.protocol = "wss:";
  }
  return parsed.toString();
}

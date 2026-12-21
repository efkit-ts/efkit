const OIDC_PARAMS = [
  "code",
  "state",
  "session_state",
  "iss",
  "error",
  "error_description",
  "error_uri",
] as const;

/** True for a same-origin local path: starts with `/` and not `//`. */
function isSafeReturnTo(value: string): boolean {
  return value.startsWith("/") && !value.startsWith("//");
}

/** The kind of OIDC response a URL carries, or undefined when it carries none. */
function responseKind(href: string): "signin" | "signout" | undefined {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return undefined;
  }
  const params = url.searchParams;
  if (!params.has("state")) {
    return undefined;
  }
  if (params.has("code") || params.has("error")) {
    return "signin";
  }
  return "signout";
}

/** The current page's path, search and hash when it is a safe local return path. */
function currentReturnTo(): string | undefined {
  if (typeof window === "undefined") {
    return undefined;
  }
  const { pathname, search, hash } = window.location;
  const value = `${pathname}${search}${hash}`;
  return isSafeReturnTo(value) ? value : undefined;
}

/** Removes only OIDC response parameters from the current address bar, preserving the rest. */
function cleanCurrent(): void {
  if (typeof window === "undefined") {
    return;
  }
  let url: URL;
  try {
    url = new URL(window.location.href);
  } catch {
    return;
  }
  const raw = url.search.startsWith("?") ? url.search.slice(1) : "";
  if (raw.length === 0) {
    return;
  }
  const kept: string[] = [];
  let changed = false;
  for (const part of raw.split("&")) {
    if (part.length === 0) {
      continue;
    }
    const equal = part.indexOf("=");
    const rawKey = equal === -1 ? part : part.slice(0, equal);
    let key = rawKey;
    try {
      key = decodeURIComponent(rawKey.replace(/\+/g, " "));
    } catch {
      key = rawKey;
    }
    if ((OIDC_PARAMS as readonly string[]).includes(key)) {
      changed = true;
      continue;
    }
    kept.push(part);
  }
  if (!changed) {
    return;
  }
  const search = kept.length > 0 ? `?${kept.join("&")}` : "";
  const next = `${url.pathname}${search}${url.hash}`;
  window.history.replaceState(null, "", next);
}

/** Extracts a validated local `returnTo` from the OIDC user state. */
function returnToFromState(state: unknown): string | undefined {
  if (typeof state !== "object" || state === null || !("returnTo" in state)) {
    return undefined;
  }
  const value = (state as { readonly returnTo?: unknown }).returnTo;
  return typeof value === "string" && isSafeReturnTo(value) ? value : undefined;
}

/** URL helpers for callback detection, return-path validation and OIDC parameter cleanup. */
export const authUrl = {
  isSafeReturnTo,
  responseKind,
  currentReturnTo,
  cleanCurrent,
  returnToFromState,
};

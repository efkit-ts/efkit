import type { PageContext } from "../types/ui.js";

const emptyQuery: Readonly<Record<string, string>> = Object.freeze({});

/** The request's context as a component reads it. */
export function pageContext(url: string): PageContext {
  const parsed = new URL(url);
  return {
    url,
    query: parsed.search === "" ? emptyQuery : Object.fromEntries(parsed.searchParams),
  };
}

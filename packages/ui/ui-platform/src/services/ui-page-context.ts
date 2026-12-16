import type { PageContext } from "../types/ui.js";

/** The request's context as a component reads it. */
export function pageContext(url: string): PageContext {
  return { url, query: Object.fromEntries(new URL(url).searchParams) };
}

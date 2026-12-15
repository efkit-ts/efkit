import type { UiPageContext } from "../types/ui.js";

/** The request's context as a component reads it. */
export function uiPageContext(url: string): UiPageContext {
  return { url, query: Object.fromEntries(new URL(url).searchParams) };
}

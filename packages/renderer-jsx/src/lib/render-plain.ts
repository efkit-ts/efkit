import type { HtmlToTextOptions, SelectorDefinition } from "html-to-text";
import { convert } from "html-to-text";
import type { JsxInput } from "../types/jsx-renderer.js";
import { renderJsx } from "./render-jsx.js";

// Images, titles and elements marked `data-skip-in-text` stay out, a link shows its address
// after its text unless they match, and a table cell starts a line.
const selectors: SelectorDefinition[] = [
  { selector: "img", format: "skip" },
  { selector: "title", format: "skip" },
  { selector: "[data-skip-in-text=true]", format: "skip" },
  { selector: "a", options: { linkBrackets: false, hideLinkHrefIfSameAsText: true } },
  ...["td", "th"].map((selector) => ({
    selector,
    format: "block" as const,
    options: { leadingLineBreaks: 1, trailingLineBreaks: 1 },
  })),
];

/** Evaluates a component with its props, or already evaluated children, into plain text. */
export async function renderPlain<P extends object>(
  input: JsxInput<P>,
  props?: P,
  options?: HtmlToTextOptions,
): Promise<string> {
  const html = await renderJsx(input, props);
  return convert(html, {
    wordwrap: false,
    ...options,
    selectors: [...selectors, ...(options?.selectors ?? [])],
  }).trim();
}

import type { Document } from "domhandler";
import { parseDocument } from "htmlparser2";
import postcss from "postcss";
import { collectRules } from "./collect-rules.js";
import { prepareCss } from "./prepare-css.js";
import { matching } from "./select.js";
import { startTagWithStyle } from "./start-tag.js";
import { styleAttribute } from "./style-attribute.js";
import { styleBlock } from "./style-block.js";

/** Moves the sheet's unconditional declarations into `style` attributes and the rest into the head. */
export function inlineCss(html: string, build: (candidates: readonly string[]) => string): string {
  const document = parseDocument(html, { withStartIndices: true });
  const candidates = new Set<string>();
  for (const element of matching("[class]", document)) {
    for (const name of (element.attribs["class"] ?? "").split(/\s+/)) {
      if (name) {
        candidates.add(name);
      }
    }
  }
  const { css, registered } = prepareCss(build([...candidates]));
  const sheet = postcss.parse(css);
  const { patches, inlined } = collectRules(sheet, document);
  for (const rule of inlined) {
    rule.remove();
  }
  const block = styleBlock(sheet, registered);
  const at = block ? headEnd(html, document, sheet) : Infinity;
  const style = block ? `<style>${block}</style>` : "";
  const edits = [...patches].map(([element, applied]) => {
    const start = element.startIndex ?? 0;
    const attribute = styleAttribute(element.attribs.style, applied, registered);
    return { start, ...startTagWithStyle(html, start, attribute) };
  });
  let output = html.slice(0, at) + style + html.slice(at);
  for (const edit of edits.sort((left, right) => right.start - left.start)) {
    const shift = edit.start >= at ? style.length : 0;
    output = output.slice(0, edit.start + shift) + edit.text + output.slice(edit.end + shift);
  }
  return output;
}

function headEnd(html: string, document: Document, sheet: postcss.Root): number {
  const head = matching("head", document)[0];
  const at = head?.startIndex == null ? -1 : html.indexOf("</head", head.startIndex);
  if (at !== -1) {
    return at;
  }
  const selectors: string[] = [];
  sheet.walkRules((rule) => {
    selectors.push(rule.selector);
  });
  throw new TypeError(
    `Email styles need a <head> element, which these selectors use: ${selectors.join(", ")}`,
  );
}

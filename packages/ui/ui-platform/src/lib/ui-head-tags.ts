import type { PageHead } from "../types/ui.js";
import { headAttribute } from "./ui-head-attribute.js";

const escape = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

/** A page's head as the server writes it into the document. */
export function uiHeadTags(head: PageHead | undefined): string {
  if (head === undefined) {
    return "";
  }
  let tags =
    head.title === undefined ? "" : `<title ${headAttribute}>${escape(head.title)}</title>`;
  for (const meta of head.meta ?? []) {
    const [key, name] = "name" in meta ? ["name", meta.name] : ["property", meta.property];
    tags += `<meta ${headAttribute} ${key}="${escape(name)}" content="${escape(meta.content)}">`;
  }
  for (const link of head.links ?? []) {
    tags += `<link ${headAttribute} rel="${escape(link.rel)}" href="${escape(link.href)}">`;
  }
  return tags;
}

import type { PageHead } from "../types/ui.js";
import { headAttribute } from "../lib/ui-head-attribute.js";

/** Replaces the head tags the previous page's `head` wrote with the next page's. */
export function applyHead(document: Document, head: PageHead | undefined): void {
  for (const tag of document.head.querySelectorAll(`[${headAttribute}]`)) {
    tag.remove();
  }
  if (head === undefined) {
    return;
  }
  const add = (name: string, attributes: Readonly<Record<string, string>>) => {
    const tag = document.createElement(name);
    tag.setAttribute(headAttribute, "");
    for (const [key, value] of Object.entries(attributes)) {
      tag.setAttribute(key, value);
    }
    document.head.append(tag);
    return tag;
  };
  if (head.title !== undefined) {
    add("title", {}).textContent = head.title;
  }
  for (const meta of head.meta ?? []) {
    add("meta", meta);
  }
  for (const link of head.links ?? []) {
    add("link", { rel: link.rel, href: link.href });
  }
}

import type { ReactNode } from "react";
import { rootId } from "@efkit/ui-platform";
import { createElement } from "react";

/**
 * The document React renders on the server and hydrates in the browser: the head, which React
 * fills with the `<title>`, `<meta>` and `<link>` a page renders anywhere in its tree, and the
 * body, holding the page in the UI's root element. `lang` is written as `<html lang>`.
 */
export function Document({
  lang,
  children,
}: {
  readonly lang?: string | undefined;
  readonly children?: ReactNode;
}): ReactNode {
  return createElement(
    "html",
    lang ? { lang } : null,
    createElement("head", null),
    createElement("body", null, createElement("div", { id: rootId }, children)),
  );
}

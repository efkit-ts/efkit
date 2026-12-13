import type { AnyNode, Element } from "domhandler";
import { selectAll } from "css-select";

/** The elements a selector matches in a document parsed by htmlparser2. */
export function matching(selector: string, document: AnyNode): Element[] {
  return selectAll<AnyNode, Element>(selector, document, { xmlMode: false });
}

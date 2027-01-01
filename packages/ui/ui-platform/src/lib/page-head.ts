import type { PageHead, UiPageDefinition } from "../types/ui.js";

/** The head `@Page` declares for a page, made from the props its component renders with. */
export const pageHead = (definition: UiPageDefinition, props: unknown): PageHead | undefined =>
  typeof definition.head === "function"
    ? (definition.head as (props: unknown) => PageHead)(props)
    : definition.head;

import type { Children, Component } from "@kitajs/html";

/** Evaluated children, or a component that receives `props` when rendered. */
export type JsxInput<P extends object = object> = Children | Component<P>;

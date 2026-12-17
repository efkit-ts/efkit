/** What a browser holds: the pages whose `handle()` need not run, and a validator for each thing it holds. */
export interface Have {
  /** Page keys (`levelKey`) whose data the browser may reuse without a `handle()`. */
  readonly skip: ReadonlySet<string>;
  /** The `hashOf` of what the browser holds, by page key or `layout:<path>`. */
  readonly etags: ReadonlyMap<string, string>;
}

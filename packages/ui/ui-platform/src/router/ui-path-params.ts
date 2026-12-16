type Value = string | number;

/**
 * The parameters a route path takes, read from its literal type: `:id` is required, `:id?` is
 * optional, and `*rest` takes the remaining segments.
 */
export type PathParams<Path extends string> = Path extends `${infer Head}/${infer Tail}`
  ? PathParams<Head> & PathParams<Tail>
  : Path extends `:${infer Name}?`
    ? { readonly [Key in Name]?: Value }
    : Path extends `:${infer Name}` | `*${infer Name}`
      ? { readonly [Key in Name]: Value }
      : unknown;

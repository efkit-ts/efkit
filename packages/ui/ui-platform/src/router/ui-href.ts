declare const hrefBrand: unique symbol;

/** An address `href` built from a route path, whose parameters were checked: what `navigate` takes. */
export type Href = string & { readonly [hrefBrand]: true };

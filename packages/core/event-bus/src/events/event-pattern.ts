/** One compiled segment of an event pattern. */
export type Segment =
  | { readonly kind: "static"; readonly text: string }
  | { readonly kind: "param"; readonly name: string }
  | { readonly kind: "wildcard" };

export interface EventPattern {
  /** Declared pattern body, used for diagnostics. */
  readonly source: string;
  readonly segments: readonly Segment[];
}

/** A handler compiled against one pattern; `select` receives frozen params on a hit. */
export interface PatternHit<T> {
  readonly value: T;
  readonly params: Readonly<Record<string, string>>;
}

export interface PatternGroup<T> {
  readonly select: (key: string) => PatternHit<T> | undefined;
}

/** @typeParam A - The value type carried in `data`. */
export interface SingleResult<A> {
  readonly data: A;
}

/** @typeParam A - The item type in `data`. */
export interface MultipleResult<A> {
  readonly data: readonly A[];
  /** Number of matching records across all pages, if known. */
  readonly total?: number;
}

export type EmptyResult = undefined;

export const Result = {
  single<A>(data: A): SingleResult<A> {
    return { data };
  },
  multiple<A>(data: readonly A[], total?: number): MultipleResult<A> {
    return total === undefined ? { data } : { data, total };
  },
  empty(): EmptyResult {
    return undefined;
  },
};

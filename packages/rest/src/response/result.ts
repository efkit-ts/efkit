export const Result = {
  single<T>(data: T): { readonly data: T } {
    return { data };
  },
  multiple<T>(
    data: readonly T[],
    total?: number,
  ): { readonly data: readonly T[]; readonly total?: number } {
    return total === undefined ? { data } : { data, total };
  },
  empty(): null {
    return null;
  },
};

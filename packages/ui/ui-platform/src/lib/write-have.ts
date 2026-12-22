/** The value of `reuseHeader` for what a browser holds. */
export function writeHave(have: {
  skip: Iterable<string>;
  etags: Iterable<[string, string]>;
}): string {
  return encodeURIComponent(
    JSON.stringify({ skip: [...have.skip], etags: Object.fromEntries(have.etags) }),
  );
}

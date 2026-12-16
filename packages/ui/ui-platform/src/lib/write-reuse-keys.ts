/** The value of `reuseHeader` for the pages a browser holds. */
export function writeReuseKeys(keys: readonly string[]): string {
  return encodeURIComponent(JSON.stringify(keys));
}

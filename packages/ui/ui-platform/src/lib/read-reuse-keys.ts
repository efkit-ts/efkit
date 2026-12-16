/** The pages a browser holds, from its `reuseHeader`; none when it is absent or unreadable. */
export function readReuseKeys(value: string | null): ReadonlySet<string> {
  if (!value) {
    return new Set();
  }
  try {
    const keys: unknown = JSON.parse(decodeURIComponent(value));
    return new Set(Array.isArray(keys) ? keys.filter((key) => typeof key === "string") : []);
  } catch {
    return new Set();
  }
}

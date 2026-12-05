/**
 * Adds `entry` to the exported array `array` in `source` and its import to the
 * top of the file. A repeated entry returns `source` unchanged.
 */
export function addArrayEntry(
  source: string,
  array: string,
  entry: string,
  imported: string,
): string {
  const declaration = new RegExp(`^(export const ${array}\\s*=\\s*\\[)([^\\]]*)(\\];?)`, "m");
  const match = declaration.exec(source);
  if (!match) {
    throw new Error(`anchor "export const ${array} = []" not found`);
  }
  const items = match[2]!
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  const listed = items.includes(entry);
  const imported2 = source.includes(imported);
  if (listed && imported2) {
    return source;
  }
  if (!listed) {
    items.push(entry);
  }
  const updated =
    source.slice(0, match.index) +
    match[1] +
    items.join(", ") +
    match[3] +
    source.slice(match.index + match[0].length);
  return imported2 ? updated : `${imported}\n${updated}`;
}

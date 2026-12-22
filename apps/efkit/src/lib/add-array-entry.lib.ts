/**
 * Adds `entry` to the array `source` declares or names `array`, and its import
 * to the top of the file. The array is an exported list
 * (`export const items = []`) or an object property (`entities: []`). A
 * repeated entry returns `source` unchanged.
 */
export function addArrayEntry(
  source: string,
  array: string,
  entry: string,
  imported: string,
): string {
  const declaration = new RegExp(
    String.raw`^(\s*(?:export const )?${array}\s*[=:]\s*\[)([^\]]*)(\])`,
    "m",
  );
  const match = declaration.exec(source);
  if (!match) {
    throw new Error(`anchor "${array} = []" not found`);
  }
  const items = match[2]!
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  const listed = items.includes(entry);
  const importedAlready = source.includes(imported);
  if (listed && importedAlready) {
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
  return importedAlready ? updated : `${imported}\n${updated}`;
}

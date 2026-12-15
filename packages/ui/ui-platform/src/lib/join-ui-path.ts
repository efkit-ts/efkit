/** Joins route parts into one absolute path: a leading slash, no trailing one but for `/`. */
export function joinUiPath(...parts: readonly string[]): string {
  const joined = parts
    .flatMap((part) => part.split("/"))
    .filter((segment) => segment !== "")
    .join("/");
  return `/${joined}`;
}

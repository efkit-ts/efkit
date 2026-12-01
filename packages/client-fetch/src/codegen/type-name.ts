/** The TypeScript name of a `components.schemas` entry. */
export function typeName(name: string) {
  const safe = name.replace(/[^\w$]/g, "_");
  return /^\d/.test(safe) ? `_${safe}` : safe;
}

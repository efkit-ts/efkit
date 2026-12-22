/** Checks the `slots` of a page or layout: each a non-empty name, none listed twice. */
export function checkSlotNames(owner: string, names: readonly string[] | undefined): void {
  if (names === undefined) {
    return;
  }
  if (!Array.isArray(names) || names.some((name) => typeof name !== "string" || name === "")) {
    throw new TypeError(`${owner} slots must be a list of non-empty slot names`);
  }
  const duplicate = names.find((name, index) => names.indexOf(name) !== index);
  if (duplicate !== undefined) {
    throw new TypeError(`${owner} lists the slot "${duplicate}" twice`);
  }
}

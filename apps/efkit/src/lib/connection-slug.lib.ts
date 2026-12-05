/** Two names with the same slug produce the same identifiers, so only one of them is allowed. */
export function connectionSlug(name: string): string {
  return name.replace(/[-_]/g, "").toLowerCase();
}

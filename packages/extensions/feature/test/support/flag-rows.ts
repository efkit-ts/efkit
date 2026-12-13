/** The flags of the rows an entity stores: each key with its boolean or branch name. */
export function toFlags(rows: readonly { readonly key: string; readonly value: string }[]) {
  return Object.fromEntries(rows.map(({ key, value }) => [key, value]));
}

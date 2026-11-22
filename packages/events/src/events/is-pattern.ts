/** A declaration is a pattern when any segment carries `{name}` or `*`. */
export function isPattern(source: string): boolean {
  return /[*{}]/.test(source);
}

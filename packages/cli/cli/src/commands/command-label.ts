const label = /^[a-zA-Z][a-zA-Z0-9_-]*(:[a-zA-Z][a-zA-Z0-9_-]*)*$/;

export function isCommandLabel(value: unknown): boolean {
  return typeof value === "string" && label.test(value) && !Object.hasOwn(Object.prototype, value);
}

export function isCommandName(value: unknown): boolean {
  return (
    typeof value === "string" &&
    /^[a-zA-Z][a-zA-Z0-9_-]*$/.test(value) &&
    !Object.hasOwn(Object.prototype, value)
  );
}

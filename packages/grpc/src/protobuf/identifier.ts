const identifier = /^[a-zA-Z][a-zA-Z0-9_]*$/;

export function isProtoIdentifier(value: unknown): value is string {
  return (
    typeof value === "string" && identifier.test(value) && !Object.hasOwn(Object.prototype, value)
  );
}

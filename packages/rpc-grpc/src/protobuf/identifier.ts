const identifier = /^[a-zA-Z]\w*$/;

export function isProtoIdentifier(value: unknown): value is string {
  return (
    typeof value === "string" && identifier.test(value) && !Object.hasOwn(Object.prototype, value)
  );
}

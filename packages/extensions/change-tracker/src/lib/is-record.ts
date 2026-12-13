/** Whether `value` is an object that is neither an array nor a `Date`: a node a diff or a merge enters. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" && value !== null && !Array.isArray(value) && !(value instanceof Date)
  );
}

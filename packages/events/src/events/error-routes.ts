/**
 * Derive the `error:` namespace identity for a reported failure. Named error
 * subclasses route to `error:<name>` even when they inherit the default
 * `"Error"` name; plain Errors and non-Errors fall back to the `error` root.
 */
export function errorEventName(error: unknown): string {
  if (error instanceof Error) {
    const name =
      error.name !== "Error" ? error.name : (error.constructor as { name?: string }).name;
    if (typeof name === "string" && name !== "Error") {
      return `error:${name}`;
    }
  }
  return "error";
}

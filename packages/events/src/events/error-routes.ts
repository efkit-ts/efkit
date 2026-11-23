/**
 * Derive the `error:` namespace identity for a reported failure. Failures
 * carrying an error code route to `error:{code}` (string or number);
 * otherwise named error subclasses fall back to `error:{name}` — including
 * subclasses that inherit the default `"Error"` name — and everything else
 * routes to the `error` root.
 */
export function errorEventName(error: unknown): string {
  if (error instanceof Error) {
    const code = (error as { readonly code?: unknown }).code;
    if (
      (typeof code === "string" && code !== "") ||
      (typeof code === "number" && Number.isFinite(code))
    ) {
      return `error:${code}`;
    }
    const name =
      error.name !== "Error" ? error.name : (error.constructor as { name?: string }).name;
    if (typeof name === "string" && name !== "Error") {
      return `error:${name}`;
    }
  }
  return "error";
}

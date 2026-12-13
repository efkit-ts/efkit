export function resolveStage(
  lifecycle: { readonly before: readonly string[]; readonly after: readonly string[] },
  stage?: string,
): string {
  if (
    !lifecycle ||
    !Array.isArray(lifecycle.before) ||
    !Array.isArray(lifecycle.after) ||
    lifecycle.before.length === 0
  ) {
    throw new TypeError("Invalid rate limit lifecycle");
  }
  const resolved = stage ?? lifecycle.before[0];
  if (typeof resolved !== "string" || !lifecycle.before.includes(resolved)) {
    throw new TypeError("Invalid rate limit stage");
  }
  return resolved;
}

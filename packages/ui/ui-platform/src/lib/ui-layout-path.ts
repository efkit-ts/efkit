/** Normalizes a layout's path: a static absolute path, no trailing slash but for `/` itself. */
export function uiLayoutPath(path: string): string {
  if (!path.startsWith("/") || /[:*]/.test(path)) {
    throw new TypeError(`A layout's path must be a static absolute path: ${path}`);
  }
  return path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;
}

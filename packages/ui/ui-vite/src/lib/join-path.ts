/** A route under a `@UseUi` prefix, as `@UseHttp`'s `server.url` joins it: `/users` + `/:id` is `/users/:id`. */
export function joinPath(prefix: string, path: string): string {
  const base = prefix.endsWith("/") ? prefix.slice(0, -1) : prefix;
  return path === "/" ? base || "/" : `${base}${path}`;
}

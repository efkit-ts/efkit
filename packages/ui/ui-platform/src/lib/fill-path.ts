/** A route with its params in place: `/orgs/:org` and `{ org: "a" }` is `/orgs/a`. */
export function fillPath(path: string, params: Readonly<Record<string, string>>): string {
  return path.replace(/:([A-Za-z0-9_]+)\??/g, (_, name: string) =>
    encodeURIComponent(params[name] ?? ""),
  );
}

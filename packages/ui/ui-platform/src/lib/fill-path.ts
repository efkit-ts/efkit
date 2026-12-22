/** A route with its params in place: `/orgs/:org` and `{ org: "a" }` is `/orgs/a`. */
export function fillPath(path: string, params: Readonly<Record<string, string>>): string {
  return path.replace(/:(\w+)\??/g, (_, name: string) => encodeURIComponent(params[name] ?? ""));
}

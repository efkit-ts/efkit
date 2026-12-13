/** Namespaces are plain identifiers; patterns live only in the event part. */
const namespacePattern = /^[A-Za-z][A-Za-z0-9_-]*(\.[A-Za-z_][A-Za-z0-9_-]*)*$/;

/**
 * A declaration is a pattern when any segment of its **event part** carries
 * `{name}` or `*`, and the event part is dot-separated. Event parts that
 * contain `/` are path-shaped identities (HTTP routes): whole-string exact
 * keys whose parameters belong to the router, never the event grammar. The
 * `namespace:` prefix (everything before the first colon) must stay a plain
 * identifier.
 */
export function isPattern(source: string): boolean {
  const separator = source.indexOf(":");
  const namespace = separator === -1 ? "" : source.slice(0, separator);
  const event = separator === -1 ? source : source.slice(separator + 1);
  if (namespace !== "" && !namespacePattern.test(namespace)) {
    return false;
  }
  if (event.includes("/")) {
    return false;
  }
  return /[*{}]/.test(event);
}

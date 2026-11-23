/** Namespaces are plain identifiers; patterns live only in the event part. */
const namespacePattern = /^[A-Za-z][A-Za-z0-9_-]*$/;

/**
 * A declaration is a pattern when any segment of its **event part** carries
 * `{name}` or `*`. The `namespace:` prefix (everything before the first
 * colon) must stay a plain identifier: `chat:room.{roomId}.join` is a
 * pattern, `chat.*:room.join` and `{ns}:event` are not declarations at all.
 * Colon-less declarations have no namespace and treat the whole string as
 * the event part.
 */
export function isPattern(source: string): boolean {
  const separator = source.indexOf(":");
  const namespace = separator === -1 ? "" : source.slice(0, separator);
  const event = separator === -1 ? source : source.slice(separator + 1);
  if (namespace !== "" && !namespacePattern.test(namespace)) {
    return false;
  }
  return /[*{}]/.test(event);
}

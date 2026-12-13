const taskName = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;

/** Task names, schedule ids and persistent namespaces: no colon, brace, wildcard or whitespace. */
export function isTaskName(name: unknown): name is string {
  return typeof name === "string" && taskName.test(name);
}

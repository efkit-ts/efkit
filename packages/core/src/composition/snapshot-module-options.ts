export function snapshotModuleOptions<T>(value: T): T {
  return value &&
    typeof value === "object" &&
    (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)
    ? (Object.freeze({ ...value }) as T)
    : value;
}

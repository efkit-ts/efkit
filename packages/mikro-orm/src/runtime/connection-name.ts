const pattern = /^[A-Za-z][A-Za-z0-9_-]*$/;

/** A connection name is one identifier-like segment, so it can name a key or a class. */
export function assertConnectionName(name: string): void {
  if (!pattern.test(name)) {
    throw new TypeError(`Invalid mikro-orm connection name: ${name}`);
  }
}

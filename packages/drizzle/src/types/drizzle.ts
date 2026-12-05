export interface DrizzleOptions<Db> {
  /** The Drizzle database, injected as-is. */
  readonly database: Db;
  /** Closes the driver client at shutdown; omit when the host owns the client. */
  readonly close?: () => Promise<void> | void;
}

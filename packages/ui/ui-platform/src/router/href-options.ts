/** Query parameters; a repeated name takes an array, and `undefined` leaves the name out. */
export type HrefQuery = Readonly<
  Record<string, string | number | boolean | readonly (string | number | boolean)[] | undefined>
>;

/** What follows the path of an address, beside its parameters. */
export interface HrefOptions {
  /** The fragment, without the `#`. */
  readonly hash?: string;
}

/** What follows the path of an address. */
export interface HrefOptions {
  /** Query parameters; a repeated name takes an array, and `undefined` leaves the name out. */
  readonly query?: Readonly<
    Record<string, string | number | boolean | readonly (string | number | boolean)[] | undefined>
  >;
  /** The fragment, without the `#`. */
  readonly hash?: string;
}

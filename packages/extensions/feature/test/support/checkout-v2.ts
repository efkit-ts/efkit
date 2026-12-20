/** The branch a generator declares. */
export class CheckoutV2 {
  static built = 0; // NOSONAR: test counter is reassigned by the tests
  readonly branch = "redesigned";

  constructor() {
    CheckoutV2.built++;
  }
}

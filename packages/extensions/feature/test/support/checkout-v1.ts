/** The branch a token declares. */
export class CheckoutV1 {
  static built = 0; // NOSONAR: test counter is reassigned by the tests
  readonly branch = "control";

  constructor() {
    CheckoutV1.built++;
  }
}

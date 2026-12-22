/** The branch an Effect declares. */
export class PilotCheckout {
  static built = 0; // NOSONAR: test counter is reassigned by the tests
  readonly branch = "pilot";

  constructor() {
    PilotCheckout.built++;
  }
}

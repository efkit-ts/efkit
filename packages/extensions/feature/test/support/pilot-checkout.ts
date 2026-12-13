/** The branch an Effect declares. */
export class PilotCheckout {
  static built = 0;
  readonly branch = "pilot";

  constructor() {
    PilotCheckout.built++;
  }
}

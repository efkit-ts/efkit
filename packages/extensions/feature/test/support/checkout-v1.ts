/** The branch a token declares. */
export class CheckoutV1 {
  static built = 0;
  readonly branch = "control";

  constructor() {
    CheckoutV1.built++;
  }
}

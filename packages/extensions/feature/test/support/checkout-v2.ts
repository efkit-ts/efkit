/** The branch a generator declares. */
export class CheckoutV2 {
  static built = 0;
  readonly branch = "redesigned";

  constructor() {
    CheckoutV2.built++;
  }
}

export interface PaymentEvents {
  readonly completed: { readonly id: string };
  readonly failed: { readonly message: string };
}

import type { EventLifecycle } from "@efkit/events";

/** A lifecycle whose `guard` stage is where the test authenticates. */
export const CheckoutLifecycle = Object.freeze({
  before: Object.freeze(["guard"]),
  after: Object.freeze([]),
}) satisfies EventLifecycle;

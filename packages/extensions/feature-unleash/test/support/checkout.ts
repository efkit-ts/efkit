import { Feature } from "@efkit/feature";
import { Effect } from "effect";
import { Control } from "./control.js";
import { Pilot } from "./pilot.js";

/** A flag Unleash answers with a variant name. */
export const Checkout = Feature.variant("checkout.experiment", {
  variants: { control: Control, pilot: Effect.succeed(new Pilot()) },
  default: "control",
});

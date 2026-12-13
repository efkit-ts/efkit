import { Feature } from "@efkit/feature";
import { FastRefund } from "./fast-refund.js";
import { SlowRefund } from "./slow-refund.js";

/** A flag Unleash answers with the state of a toggle without variants. */
export const FastRefunds = Feature.enable("payments.fast-refunds", FastRefund, SlowRefund);

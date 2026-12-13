import { defineStateMachine } from "@efkit/state-machine";
import { Ticket } from "./ticket.js";

/** A machine of another entity, to register next to the order's. */
export const ticketFlow = defineStateMachine(Ticket, "/status", {
  open: { from: "draft", to: "open" },
});

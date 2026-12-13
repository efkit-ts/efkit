import { createChangeEvent } from "@efkit/change-tracker";
import { Ticket } from "./ticket.js";

/** The ticket's event of the application's own, for handlers the tracker notifies. */
export const TicketStatusChanged = createChangeEvent(Ticket, (change) => change.has("/status"));

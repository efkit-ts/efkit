import { createChangeEvent } from "@efkit/change-tracker";
import { Order } from "./order.js";

/** An event of the application's own, for handlers the tracker notifies. */
export const OrderStatusChanged = createChangeEvent(Order, (change) => change.has("/status"));

import { createChangeEvent } from "@efkit/change-tracker";
import { Order } from "./order.js";

export const OrderCancelled = createChangeEvent(Order, (change) =>
  change.transition("/status", "pending", "cancelled"),
);

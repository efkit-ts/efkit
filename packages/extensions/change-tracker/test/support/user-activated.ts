import { createChangeEvent } from "@efkit/change-tracker";
import { User } from "./user.js";

export const UserActivated = createChangeEvent(User, (change) =>
  change.changedTo("/isActive", true),
);

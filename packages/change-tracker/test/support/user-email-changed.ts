import { createChangeEvent } from "@efkit/change-tracker";
import { User } from "./user.js";

/** A user whose email changed, as long as the name did not. */
export const UserEmailChanged = createChangeEvent(
  User,
  (change) => change.has("/email") && !change.has("/name"),
);

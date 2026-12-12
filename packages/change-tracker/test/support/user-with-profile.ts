import { User } from "./user.js";

/** A user with a profile, as most tests start from. */
export const user = (email = "alice@example.com") => {
  const created = new User("u1", email);
  created.profile = { city: "London", nickname: "al" };
  return created;
};

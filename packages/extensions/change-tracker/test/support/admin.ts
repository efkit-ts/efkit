import { User } from "./user.js";

export class Admin extends User {
  clearance = "high";

  constructor(id: string, email: string) {
    super(id, email);
  }
}

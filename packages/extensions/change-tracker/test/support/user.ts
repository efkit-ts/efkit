/** A user as an application holds it: a class with nested data, an array and a date. */
export class User {
  isActive = false;
  profile: { city: string; nickname?: string } | undefined;
  role?: string;
  address?: { city: string };
  tags: string[] = [];
  updatedAt = new Date(0);

  constructor(
    public id: string,
    public email: string,
    public name = "Alice",
  ) {}

  label(): string {
    return `${this.id} <${this.email}>`;
  }
}

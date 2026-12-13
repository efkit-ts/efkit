/** The entity the test machine decides about: its status is the state field. */
export class Order {
  shipped = false;

  constructor(
    public id: string,
    public status = "draft",
    public reserved = 0,
  ) {}
}

export class InvalidGreetingName extends Error {
  constructor() {
    super("Name must not be empty");
  }
}

import type { GreetingRepository } from "../../contracts/abstracts/greeting-repository.abstract.js";

export class InMemoryGreetingRepository implements GreetingRepository {
  constructor(
    private readonly prefix = "Hello",
    private readonly suffix = "!",
  ) {}

  greet(name: string): string {
    return `${this.prefix}, ${name}${this.suffix}`;
  }
}

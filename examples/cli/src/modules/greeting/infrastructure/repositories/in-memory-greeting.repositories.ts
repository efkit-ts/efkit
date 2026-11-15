import type { GreetingRepository } from "../../contracts/abstracts/greeting-repository.abstract.js";

export class InMemoryGreetingRepository implements GreetingRepository {
  greet(name: string): string {
    return `Hello, ${name}!`;
  }
}

import { GreetingRepository } from "../../contracts/abstracts/greeting-repository.abstract.js";

export class GreetingService {
  constructor(private readonly greetings: GreetingRepository) {}

  execute(name: string): string {
    return this.greetings.greet(name);
  }
}

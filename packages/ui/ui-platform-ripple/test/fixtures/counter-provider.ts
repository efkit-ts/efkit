import { CounterService } from "./counter-service";

class Count {
  value = 100;

  bump(delta: number) {
    this.value += delta;
    return this.value;
  }

  describe() {
    return `counter is ${this.value}`;
  }
}

/** Builds one counter for the application that provides it. */
export const counterService = {
  token: CounterService,
  use: Count,
};

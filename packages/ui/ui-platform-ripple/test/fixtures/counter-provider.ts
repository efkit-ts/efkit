import { CounterService } from "./counter-service";

class Count {
  value = 100;

  bump(delta: number) {
    return (this.value += delta);
  }

  describe() {
    return `counter is ${this.value}`;
  }
}

/** Builds one counter for the application that provides it. */
export const counterService = {
  token: CounterService,
  *use() {
    return new Count();
  },
};

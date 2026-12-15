/** A stateful service a server function changes, one instance per application. */
export class CounterService {
  value = 100;

  bump(delta: number) {
    return (this.value += delta);
  }

  describe() {
    return `counter is ${this.value}`;
  }
}

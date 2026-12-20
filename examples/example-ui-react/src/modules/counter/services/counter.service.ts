/** A stateful service the server action changes: one instance serves every request. */
export class CounterService {
  #value = 100;

  get value(): number {
    return this.#value;
  }

  bump(delta: number): number {
    this.#value += delta;
    return this.#value;
  }
}

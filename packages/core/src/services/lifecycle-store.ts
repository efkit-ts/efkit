import type { Token } from "../types/core.js";
import { tokenName } from "../providers/token-name.js";

export class LifecycleStore {
  readonly #values = new Map<Token, unknown>();

  has(token: Token): boolean {
    return this.#values.has(token);
  }

  get<T>(token: Token<T>): T {
    if (!this.#values.has(token)) {
      const name = tokenName(token);
      throw new Error(`Missing lifecycle-store value: ${name}`);
    }
    return this.#values.get(token) as T;
  }

  set<T>(token: Token<T>, value: NoInfer<T>): void {
    this.#values.set(token, value);
  }
}

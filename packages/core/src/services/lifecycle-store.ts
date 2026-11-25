import type { Token } from "../types/core.js";
import { tokenName } from "../providers/token-name.js";

export class LifecycleStore {
  #values: Map<Token, unknown> | undefined;

  has(token: Token): boolean {
    return this.#values?.has(token) ?? false;
  }

  get<T>(token: Token<T>): T {
    const values = this.#values;
    if (!values?.has(token)) {
      const name = tokenName(token);
      throw new Error(`Missing lifecycle-store value: ${name}`);
    }
    return values.get(token) as T;
  }

  set<T>(token: Token<T>, value: NoInfer<T>): void {
    this.#values ??= new Map();
    this.#values.set(token, value);
  }
}

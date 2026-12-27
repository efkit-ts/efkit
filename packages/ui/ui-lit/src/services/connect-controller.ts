import type { ReactiveController } from "lit";

/**
 * Runs a connection action once when the host connects and again when the selected service
 * changes while connected. It matches the mount-and-service behaviour of the other renderers.
 */
export class ConnectController<T> implements ReactiveController {
  #connected = false;
  #configured = false;
  #value: T | undefined;
  #run: ((value: T | undefined) => void) | undefined;

  configure(value: T | undefined, run: (value: T | undefined) => void): void {
    const changed = !this.#configured || !Object.is(value, this.#value);
    this.#configured = true;
    this.#value = value;
    this.#run = run;
    if (changed) {
      this.#invoke();
    }
  }

  hostConnected(): void {
    this.#connected = true;
    this.#invoke();
  }

  hostDisconnected(): void {
    this.#connected = false;
  }

  #invoke(): void {
    if (!this.#connected || !this.#configured) {
      return;
    }
    this.#run?.(this.#value);
  }
}

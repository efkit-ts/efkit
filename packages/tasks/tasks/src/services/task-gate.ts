/** Whether an adapter accepts work: not yet, yes, or no (`cause` says why). */
export type TaskGateStatus = "pending" | "open" | "closed";

interface Waiter {
  readonly resolve: () => void;
  readonly reject: (cause: unknown) => void;
}

/** The admission state every adapter keeps: submissions wait while it is pending and reject once it is closed. */
export class TaskGate {
  #status: TaskGateStatus = "pending";
  #cause: unknown;
  readonly #waiters: Waiter[] = [];

  get status(): TaskGateStatus {
    return this.#status;
  }

  get cause(): unknown {
    return this.#cause;
  }

  open(): void {
    if (this.#status !== "pending") {
      return;
    }
    this.#status = "open";
    for (const waiter of this.#waiters.splice(0)) {
      waiter.resolve();
    }
  }

  close(cause: unknown): void {
    if (this.#status === "closed") {
      return;
    }
    this.#status = "closed";
    this.#cause = cause;
    for (const waiter of this.#waiters.splice(0)) {
      waiter.reject(cause);
    }
  }

  /** Resolves when the adapter accepts work; rejects with the closing cause otherwise. */
  wait(): Promise<void> {
    if (this.#status === "open") {
      return Promise.resolve();
    }
    if (this.#status === "closed") {
      return Promise.reject(this.#cause);
    }
    return new Promise<void>((resolve, reject) => {
      this.#waiters.push({ resolve, reject });
    });
  }

  /** Throws the closing cause when the adapter stopped accepting work. */
  assertOpen(): void {
    if (this.#status === "closed") {
      throw this.#cause;
    }
  }
}

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { CLS_ID } from "nestjs-cls";
import { Observable, finalize, tap } from "rxjs";
import type { ClsService, ClsStore } from "nestjs-cls";

type Operation = {
  id: string;
  timestamp: number;
  parent: Operation | undefined;
  store: Map<symbol, unknown>;
  resources: DisposableStack;
  query?: unknown;
};

interface OperationStore extends ClsStore {
  operation: Operation;
}

export class NestScope {
  #cls: ClsService<OperationStore> | undefined;

  bind(cls: ClsService<OperationStore>) {
    this.#cls = cls;
  }

  current() {
    return this.#cls?.get()?.operation;
  }

  run<A>(work: (operation: Operation) => A, id: string = randomUUID(), query?: unknown): A {
    const cls = this.#cls;
    assert(cls, "ClsService is not available");
    const operation: Operation = {
      id,
      timestamp: Date.now(),
      parent: this.current(),
      store: new Map(),
      resources: new DisposableStack(),
      query,
    };
    return cls.runWith({ [CLS_ID]: id, operation }, () => work(operation));
  }

  stream<A>(work: () => Observable<A>) {
    return new Observable<A>((subscriber) =>
      this.run(() => this.finish(work).subscribe(subscriber)),
    );
  }

  finish<A>(work: () => Observable<A>) {
    const operation = this.current();
    assert(operation, "No operation scope to finalize");
    const close = () => operation.resources.dispose();
    return work().pipe(
      // A unary result can be written as soon as it is emitted.
      tap({ next: close, error: close, complete: close }),
      finalize(close),
    );
  }
}

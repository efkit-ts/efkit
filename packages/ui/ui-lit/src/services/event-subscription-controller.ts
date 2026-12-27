import type { Environment } from "@efkit/ui-platform-lit/environment";
import type { ReactiveController } from "lit";
import { runEventHandler } from "./run-event-handler.js";

/** The event source a subscription controller needs: an `on` subscription and optional connect. */
export interface EventService<E> {
  on(pattern: string, listener: (event: E) => void): () => void;
  connect?(): void;
}

/** Subscribes to a WebSocket or SSE source while the host is connected, keeping the latest handler. */
export class EventSubscriptionController<E> implements ReactiveController {
  #connected = false;
  #configured = false;
  #service: EventService<E> | undefined;
  #pattern: string | undefined;
  #handler: ((event: E) => unknown) | undefined;
  #environment: Environment | undefined;
  #connect = false;
  #stop: (() => void) | undefined;

  configure(
    service: EventService<E> | undefined,
    pattern: string,
    handler: (event: E) => unknown,
    environment: Environment | undefined,
    connect: boolean,
  ): void {
    this.#handler = handler;
    const changed =
      !this.#configured ||
      service !== this.#service ||
      pattern !== this.#pattern ||
      environment !== this.#environment ||
      connect !== this.#connect;
    this.#configured = true;
    if (!changed) {
      return;
    }
    this.#stop?.();
    this.#stop = undefined;
    this.#service = service;
    this.#pattern = pattern;
    this.#environment = environment;
    this.#connect = connect;
    this.#start();
  }

  hostConnected(): void {
    this.#connected = true;
    this.#start();
  }

  hostDisconnected(): void {
    this.#connected = false;
    this.#stop?.();
    this.#stop = undefined;
  }

  #start(): void {
    if (!this.#connected || !this.#configured || !this.#service || this.#pattern === undefined) {
      return;
    }
    const service = this.#service;
    const environment = this.#environment;
    const controller = new AbortController();
    const off = service.on(this.#pattern, (event) => {
      runEventHandler(environment, () => this.#handler?.(event), controller.signal);
    });
    this.#stop = () => {
      controller.abort();
      off();
    };
    if (this.#connect) {
      service.connect?.();
    }
  }
}

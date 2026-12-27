import type { LevelHost } from "@efkit/ui-platform-lit/controllers";
import type { Environment } from "@efkit/ui-platform-lit/environment";
import type { WsClient, WsEvent, WsHandler, WsService } from "@efkit/ui/ws";
import { EfkitController } from "@efkit/ui-platform-lit/controllers";
import { runEventHandler } from "../services/run-event-handler.js";

/** Runs a handler for events matching a pattern while the host is connected. */
export class WsSubscriptionController extends EfkitController {
  readonly #token: WsService;
  readonly #pattern: string;
  readonly #handler: WsHandler;
  #environment: Environment | undefined;
  #service: WsClient | undefined;
  #stop: (() => void) | undefined;
  #connected = false;

  constructor(host: LevelHost, token: WsService, pattern: string, handler: WsHandler) {
    super(host);
    this.#token = token;
    this.#pattern = pattern;
    this.#handler = handler;
  }

  hostConnected(): void {
    this.#connected = true;
    this.#sync();
  }

  hostDisconnected(): void {
    this.#connected = false;
    this.#stop?.();
    this.#stop = undefined;
  }

  hostUpdate(): void {
    this.#sync();
  }

  #sync(): void {
    const environment = this.environment;
    const service = environment?.resolve<WsService, WsClient>(this.#token);
    if (service === this.#service && environment === this.#environment) {
      if (this.#connected && !this.#stop && service) {
        this.#start(service, environment);
      }
      return;
    }
    this.#stop?.();
    this.#stop = undefined;
    this.#service = service;
    this.#environment = environment;
    if (this.#connected && service) {
      this.#start(service, environment);
    }
  }

  #start(service: WsClient, environment: Environment | undefined): void {
    const controller = new AbortController();
    const off = service.on(this.#pattern, (event) => {
      runEventHandler(environment, () => this.#handler(event as WsEvent), controller.signal);
    });
    this.#stop = () => {
      controller.abort();
      off();
    };
    service.connect();
  }
}

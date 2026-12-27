import type { LevelHost } from "@efkit/ui-platform-lit/controllers";
import type { Environment } from "@efkit/ui-platform-lit/environment";
import type { SseClient, SseHandler, SseService } from "@efkit/ui/sse";
import { EfkitController } from "@efkit/ui-platform-lit/controllers";
import { runEventHandler } from "../services/run-event-handler.js";

/** Subscribes to a server-sent event while the host is connected. */
export class SseEventController extends EfkitController {
  readonly #token: SseService;
  readonly #name: string;
  readonly #handler: SseHandler;
  #environment: Environment | undefined;
  #service: SseClient | undefined;
  #stop: (() => void) | undefined;
  #connected = false;

  constructor(host: LevelHost, token: SseService, name: string, handler: SseHandler) {
    super(host);
    this.#token = token;
    this.#name = name;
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
    const service = environment?.resolve<SseService, SseClient>(this.#token);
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

  #start(service: SseClient, environment: Environment | undefined): void {
    const controller = new AbortController();
    const off = service.on(this.#name, (event) => {
      runEventHandler(environment, () => this.#handler(event), controller.signal);
    });
    this.#stop = () => {
      controller.abort();
      off();
    };
  }
}

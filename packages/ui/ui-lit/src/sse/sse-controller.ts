import type { LevelHost } from "@efkit/ui-platform-lit/controllers";
import type { SseClient, SseService, SseStatus } from "@efkit/ui/sse";
import type { Store } from "@efkit/ui/store";
import { EfkitController } from "@efkit/ui-platform-lit/controllers";

/** What an SSE controller exposes: the current status and its controls. */
export interface UseSseResult {
  readonly status: SseStatus;
  connect(this: void): void;
  close(this: void): void;
}

/** Follows an SSE client's status and delegates connect/close. */
export class SseController extends EfkitController {
  readonly #token: SseService;
  #client: SseClient | undefined;
  #store: Store<SseStatus> | undefined;
  #unsubscribe: (() => void) | undefined;
  #connected = false;

  constructor(host: LevelHost, token: SseService) {
    super(host);
    this.#token = token;
  }

  get status(): SseStatus {
    this.#sync();
    return this.#store?.get() ?? "idle";
  }

  connect(): void {
    this.#sync();
    this.#client?.connect();
  }

  close(): void {
    this.#sync();
    this.#client?.close();
  }

  hostConnected(): void {
    this.#connected = true;
    this.#sync();
  }

  hostDisconnected(): void {
    this.#connected = false;
    this.#unsubscribe?.();
    this.#unsubscribe = undefined;
  }

  hostUpdate(): void {
    this.#sync();
  }

  #sync(): void {
    this.#client = this.resolve<SseService, SseClient>(this.#token);
    const store = this.resolve(this.#token.store);
    if (store !== this.#store) {
      this.#unsubscribe?.();
      this.#unsubscribe = undefined;
      this.#store = store;
    }
    if (this.#connected && store && !this.#unsubscribe) {
      this.#unsubscribe = store.subscribe(() => {
        this.host.requestUpdate();
      });
    }
  }
}

import type { LevelHost } from "@efkit/ui-platform-lit/controllers";
import type { Store } from "@efkit/ui/store";
import type { WsClient, WsService, WsState } from "@efkit/ui/ws";
import { EfkitController } from "@efkit/ui-platform-lit/controllers";

const idleState: WsState = {
  status: "idle",
  socketId: null,
  retryAttempt: 0,
  nextRetryAt: null,
  lastClose: null,
  error: null,
};

/** What a WebSocket controller exposes: the followed state and the client's controls. */
export interface UseWsResult {
  readonly state: WsState;
  connect(this: void): void;
  close(this: void): Promise<void>;
}

/** Follows a WebSocket client's state and connects it while the host is connected. */
export class WsController extends EfkitController {
  readonly #token: WsService;
  #client: WsClient | undefined;
  #store: Store<WsState> | undefined;
  #unsubscribe: (() => void) | undefined;
  #connected = false;
  #started: WsClient | undefined;

  constructor(host: LevelHost, token: WsService) {
    super(host);
    this.#token = token;
  }

  get state(): WsState {
    this.#sync();
    return this.#store?.get() ?? idleState;
  }

  connect(): void {
    this.#sync();
    this.#client?.connect();
  }

  close(): Promise<void> {
    this.#sync();
    return this.#client?.close() ?? Promise.resolve();
  }

  hostConnected(): void {
    this.#connected = true;
    this.#sync();
  }

  hostDisconnected(): void {
    this.#connected = false;
    this.#unsubscribe?.();
    this.#unsubscribe = undefined;
    this.#started = undefined;
  }

  hostUpdate(): void {
    this.#sync();
  }

  #sync(): void {
    const client = this.resolve<WsService, WsClient>(this.#token);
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
    this.#client = client;
    if (this.#connected && client && client !== this.#started) {
      this.#started = client;
      client.connect();
    }
  }
}

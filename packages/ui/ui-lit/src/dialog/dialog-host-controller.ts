import type { LevelHost } from "@efkit/ui-platform-lit/controllers";
import type { Environment } from "@efkit/ui-platform-lit/environment";
import type { DialogOptions, DialogState, DialogStoreShape } from "@efkit/ui/dialog";
import { EfkitController } from "@efkit/ui-platform-lit/controllers";
import { DialogStore } from "@efkit/ui/dialog";
import { Effect, Fiber, Stream, SubscriptionRef } from "effect";
import type { DialogHost } from "./dialog-host.js";
import { dialogOptions } from "./dialog-options.js";
import { NativeDialog } from "./native-dialog.js";

/** Follows the page's dialog store and keeps the host's view context current. */
export class DialogHostController extends EfkitController {
  #service: DialogStoreShape | undefined;
  #environment: Environment | undefined;
  #stopSubscription: (() => void) | undefined;
  #cleanupRender: (() => void) | undefined;
  #connected = false;
  #configured = false;
  #renderConfigured = false;
  #renderService: DialogStoreShape | undefined;
  #renderView: unknown;
  #renderTitle: string | undefined;
  #renderSubmit: string | undefined;
  #renderCancel: string | undefined;

  constructor(host: LevelHost) {
    super(host);
  }

  get service(): DialogStoreShape | undefined {
    this.#sync();
    return this.#service;
  }

  get state(): DialogState | undefined {
    const service = this.service;
    return service ? SubscriptionRef.getUnsafe(service.state) : undefined;
  }

  hostConnected(): void {
    this.#connected = true;
    this.#configured = false;
    this.#sync();
  }

  hostDisconnected(): void {
    this.#connected = false;
    this.#stopSubscription?.();
    this.#stopSubscription = undefined;
    this.#cleanupRender?.();
    this.#cleanupRender = undefined;
    this.#renderConfigured = false;
  }

  hostUpdate(): void {
    this.#sync();
  }

  #sync(): void {
    const environment = this.environment;
    const service = environment?.resolve(DialogStore);
    if (!this.#configured || environment !== this.#environment || service !== this.#service) {
      this.#configured = true;
      this.#environment = environment;
      this.#service = service;
      this.#stopSubscription?.();
      this.#stopSubscription = undefined;
      this.#cleanupRender?.();
      this.#cleanupRender = undefined;
      this.#renderConfigured = false;
      if (this.#connected && service) {
        this.#subscribe(service, environment);
      }
    }
    if (this.#connected && service) {
      this.#syncRender(service);
    }
  }

  #subscribe(service: DialogStoreShape, environment: Environment | undefined): void {
    const notify = () => {
      this.host.requestUpdate();
    };
    if (environment) {
      const controller = new AbortController();
      void environment
        .run(
          () =>
            Stream.runForEach(SubscriptionRef.changes(service.state), () => Effect.sync(notify)),
          controller.signal,
        )
        .catch(() => {});
      this.#stopSubscription = () => {
        controller.abort();
      };
      return;
    }
    const fiber = Effect.runFork(
      Stream.runForEach(SubscriptionRef.changes(service.state), () => Effect.sync(notify)),
    );
    this.#stopSubscription = () => {
      Effect.runFork(Fiber.interrupt(fiber));
    };
  }

  #syncRender(service: DialogStoreShape): void {
    const host = this.host as unknown as DialogHost;
    const view = host.view;
    const options = host.options as DialogOptions | undefined;
    const title = options?.title;
    const submit = options?.submitLabel;
    const cancel = options?.cancelLabel;
    if (
      this.#renderConfigured &&
      service === this.#renderService &&
      view === this.#renderView &&
      title === this.#renderTitle &&
      submit === this.#renderSubmit &&
      cancel === this.#renderCancel
    ) {
      return;
    }
    this.#renderConfigured = true;
    this.#renderService = service;
    this.#renderView = view;
    this.#renderTitle = title;
    this.#renderSubmit = submit;
    this.#renderCancel = cancel;
    this.#cleanupRender?.();
    this.#cleanupRender = undefined;
    if (view === undefined && service.state.value.context !== undefined) {
      return;
    }
    this.#cleanupRender = service.render(
      (view ?? NativeDialog) as never,
      dialogOptions(title, submit, cancel),
    );
  }
}

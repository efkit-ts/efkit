import type { LevelHost } from "@efkit/ui-platform-lit/controllers";
import type { Environment } from "@efkit/ui-platform-lit/environment";
import type { DialogOptions, DialogStoreShape } from "@efkit/ui/dialog";
import { EfkitController } from "@efkit/ui-platform-lit/controllers";
import { DialogStore } from "@efkit/ui/dialog";
import { dialogOptions } from "./dialog-options.js";

/** Sets the dialog view while the host is connected, restoring the previous view on disconnect. */
export class RenderDialogController extends EfkitController {
  readonly #view: unknown;
  readonly #options: DialogOptions | undefined;
  #service: DialogStoreShape | undefined;
  #environment: Environment | undefined;
  #cleanup: (() => void) | undefined;
  #connected = false;
  #configured = false;

  constructor(host: LevelHost, view: unknown, options?: DialogOptions) {
    super(host);
    this.#view = view;
    this.#options = options;
  }

  hostConnected(): void {
    this.#connected = true;
    this.#configured = false;
    this.#sync();
  }

  hostDisconnected(): void {
    this.#connected = false;
    this.#stop();
  }

  hostUpdate(): void {
    this.#sync();
  }

  #sync(): void {
    const environment = this.environment;
    const service = environment?.resolve(DialogStore);
    if (this.#configured && environment === this.#environment && service === this.#service) {
      return;
    }
    this.#configured = true;
    this.#environment = environment;
    this.#service = service;
    this.#stop();
    if (!this.#connected || !service) {
      return;
    }
    this.#cleanup = service.render(
      this.#view,
      dialogOptions(this.#options?.title, this.#options?.submitLabel, this.#options?.cancelLabel),
    );
  }

  #stop(): void {
    this.#cleanup?.();
    this.#cleanup = undefined;
  }
}

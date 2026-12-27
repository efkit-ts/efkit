import type { DialogOptions, DialogStoreShape } from "@efkit/ui/dialog";
import type { ReactiveController } from "lit";
import { dialogOptions } from "./dialog-options.js";

/** Sets the dialog view for a component's lifetime, restoring the previous view when it leaves. */
export class RenderDialogController implements ReactiveController {
  #connected = false;
  #configured = false;
  #service: DialogStoreShape | undefined;
  #view: unknown;
  #title: string | undefined;
  #submitLabel: string | undefined;
  #cancelLabel: string | undefined;
  #cleanup: (() => void) | undefined;

  configure(
    service: DialogStoreShape | undefined,
    view: unknown,
    options: DialogOptions | undefined,
  ): void {
    const title = options?.title;
    const submitLabel = options?.submitLabel;
    const cancelLabel = options?.cancelLabel;
    const changed =
      !this.#configured ||
      service !== this.#service ||
      view !== this.#view ||
      title !== this.#title ||
      submitLabel !== this.#submitLabel ||
      cancelLabel !== this.#cancelLabel;
    if (!changed) {
      return;
    }
    this.#configured = true;
    this.#service = service;
    this.#view = view;
    this.#title = title;
    this.#submitLabel = submitLabel;
    this.#cancelLabel = cancelLabel;
    this.#restart();
  }

  hostConnected(): void {
    this.#connected = true;
    this.#restart();
  }

  hostDisconnected(): void {
    this.#connected = false;
    this.#stop();
  }

  #restart(): void {
    this.#stop();
    if (!this.#connected || !this.#configured || !this.#service) {
      return;
    }
    this.#cleanup = this.#service.render(
      this.#view,
      dialogOptions(this.#title, this.#submitLabel, this.#cancelLabel),
    );
  }

  #stop(): void {
    this.#cleanup?.();
    this.#cleanup = undefined;
  }
}

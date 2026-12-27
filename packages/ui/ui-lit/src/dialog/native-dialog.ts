import type { DialogProps } from "@efkit/ui/dialog";
import { LitElement, nothing } from "lit";

/** The default dialog view: renders nothing and uses the browser's own dialogs. */
export class NativeDialog extends LitElement {
  static properties = {
    kind: {},
    message: {},
    title: {},
    defaultText: {},
    submitLabel: {},
    cancelLabel: {},
    onSubmit: {},
    onCancel: {},
  };
  declare kind: DialogProps["kind"];
  declare message: DialogProps["message"];
  declare title: string;
  declare defaultText: DialogProps["defaultText"];
  declare submitLabel: DialogProps["submitLabel"];
  declare cancelLabel: DialogProps["cancelLabel"];
  declare onSubmit: DialogProps["onSubmit"];
  declare onCancel: DialogProps["onCancel"];
  #ran = false;

  render() {
    return nothing;
  }

  updated(changed: Map<PropertyKey, unknown>): void {
    if (this.#ran || (!changed.has("kind") && !changed.has("message"))) {
      return;
    }
    this.#ran = true;
    if (typeof window === "undefined") {
      return;
    }
    if (this.kind === "alert") {
      window.alert(this.message);
      this.onSubmit();
    } else if (this.kind === "confirm") {
      if (window.confirm(this.message)) {
        this.onSubmit();
      } else {
        this.onCancel();
      }
    } else {
      const value = window.prompt(this.message, this.defaultText);
      if (value !== null) {
        this.onSubmit(value);
      } else {
        this.onCancel();
      }
    }
  }
}

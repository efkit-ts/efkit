import type { DialogOptions, DialogProps } from "@efkit/ui/dialog";
import type { Component } from "ripple";

/** What `DialogHost` takes: a dialog component to show, and the options every dialog says. */
export interface DialogHostProps {
  readonly view?: Component<DialogProps>;
  readonly options?: DialogOptions;
}

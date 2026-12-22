import type { DialogOptions, DialogProps } from "@efkit/ui/dialog";
import type { ComponentType } from "react";

/** What `DialogHost` takes: a dialog component to show, and the options every dialog says. */
export interface DialogHostProps {
  readonly view?: ComponentType<DialogProps>;
  readonly options?: DialogOptions;
}

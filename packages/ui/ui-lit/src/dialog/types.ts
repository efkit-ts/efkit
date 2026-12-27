import type { DialogOptions, DialogProps } from "@efkit/ui/dialog";
import type { LitElement } from "lit";

/** What `DialogHost` takes: a dialog view to show, and the options every dialog says. */
export interface DialogHostProps {
  readonly view?:
    | ((props: Readonly<DialogProps>) => unknown)
    | (abstract new (...args: never[]) => LitElement)
    | undefined;
  readonly options?: DialogOptions;
}

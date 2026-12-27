import type { DialogOptions, DialogProps } from "@efkit/ui/dialog";

/** What `DialogHost` takes: a dialog component to show, and the options every dialog says. */
export interface DialogHostProps {
  readonly view?: (props: Readonly<DialogProps>) => unknown;
  readonly options?: DialogOptions;
}

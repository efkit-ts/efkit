import type { DialogProps } from "@efkit/ui/dialog";
import type { Component } from "ripple";
import { NativeDialog as view } from "./native-dialog.tsrx";

/** The default dialog render: uses the browser's own alert, confirm and prompt. */
export const NativeDialog: Component<DialogProps> = view;

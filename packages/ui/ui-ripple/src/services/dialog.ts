import type { DialogProps } from "@efkit/ui/dialog";
import type { Component } from "ripple";
import { DialogView as view } from "./dialog.tsrx";

/**
 * The package's dialog, over the page and styled by itself: what the call said, and the buttons
 * that end the call, `submitLabel` and `cancelLabel`. `dialog.tsrx` is its render.
 */
export const DialogView: Component<DialogProps> = view;

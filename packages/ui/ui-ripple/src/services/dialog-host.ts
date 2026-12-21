import type { Component } from "ripple";
import type { DialogHostProps } from "../types/dialog-host.js";
import { DialogHost as host } from "./dialog-host.tsrx";

/**
 * The dialogs' host, once in the root layout: for as long as a dialog is shown, it draws it in a
 * portal over the page. It draws the view in the dialog context, or the view it is given, or the
 * package's `DialogView` until the application gives its own. `dialog-host.tsrx` is its render.
 */
export const DialogHost: Component<DialogHostProps> = host;

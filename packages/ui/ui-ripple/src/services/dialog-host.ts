import type { Component } from "ripple";
import { DialogHost as host } from "./dialog-host.tsrx";

/**
 * The dialogs' host, once in the root layout: for as long as a dialog is shown, it draws it in a
 * portal over the page. It draws the dialog the application gave with `renderDialog(view, options)`
 * and, until then, the package's `DialogView`, which it gives in its place for as long as it is
 * mounted. `dialog-host.tsrx` is its render.
 */
export const DialogHost: Component = host;

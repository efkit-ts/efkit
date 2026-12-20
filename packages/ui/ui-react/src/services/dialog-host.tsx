import type { DialogContext, DialogProps } from "@efkit/ui";
import type { ComponentType } from "react";
import { dialogs, renderDialog } from "@efkit/ui";
import { useEffect } from "react";
import { createPortal } from "react-dom";
import { DialogView } from "./dialog.js";
import { useStore } from "./use-store.js";

type View = ComponentType<DialogProps>;

/** The dialog the application gave with `renderDialog`; absent until it gives one. */
const viewOf = (context: DialogContext | undefined): View | undefined =>
  context?.view as View | undefined;

/**
 * The dialogs' host, once in the root layout: for as long as a dialog is shown, it draws it in a
 * portal over the page. It draws the dialog the application gave with `renderDialog(view, options)`
 * and, until then, the package's `DialogView`, which it gives in its place for as long as it is
 * mounted.
 */
export function DialogHost() {
  const context = useStore(dialogs.context);
  const shown = useStore(dialogs.shown);
  useEffect(() => {
    if (!dialogs.context.get()) {
      return renderDialog(DialogView);
    }
  }, []);
  const View = viewOf(context) ?? DialogView;
  // A portal needs the document: nothing is drawn while the server renders, when no dialog waits.
  return shown ? createPortal(<View {...shown} />, document.body) : null;
}

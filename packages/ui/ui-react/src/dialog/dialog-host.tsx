import type { DialogProps } from "@efkit/ui/dialog";
import type { ComponentType } from "react";
import { DialogStore, shownDialog } from "@efkit/ui/dialog";
import { useEffect } from "react";
import { createPortal } from "react-dom";
import type { DialogHostProps } from "./types.js";
import { useService } from "../services/use-service.js";
import { useSubscriptionRef } from "../services/use-subscription-ref.js";
import { dialogOptions } from "./dialog-options.js";
import { DialogView } from "./dialog.js";

type View = ComponentType<DialogProps>;

/**
 * The dialogs' host, once in the root layout: for as long as a dialog is shown, it draws it in a
 * portal over the page. It draws the view in the dialog context, or the view it is given, or the
 * package's `DialogView` until the application gives its own.
 */
export function DialogHost({ view, options }: DialogHostProps) {
  const service = useService(DialogStore);
  const state = useSubscriptionRef(service?.state);
  const title = options?.title;
  const submitLabel = options?.submitLabel;
  const cancelLabel = options?.cancelLabel;
  useEffect(() => {
    if (!service) {
      return;
    }
    if (view === undefined && service.state.value.context !== undefined) {
      return;
    }
    return service.render(view ?? DialogView, dialogOptions(title, submitLabel, cancelLabel));
  }, [service, view, title, submitLabel, cancelLabel]);
  const shown = service && state ? shownDialog(service, state) : undefined;
  if (!shown || typeof document === "undefined") {
    return null;
  }
  const View = (state?.context?.view as View | undefined) ?? view ?? DialogView;
  return createPortal(<View {...shown} />, document.body);
}

import type { DialogProps } from "@efkit/ui/dialog";
import { hookRuntime } from "@efkit/ui-platform-lit/hooks";
import { DialogStore, shownDialog } from "@efkit/ui/dialog";
import { nothing } from "lit";
import type { DialogHostProps } from "./types.js";
import { useService } from "../services/use-service.js";
import { useSubscriptionRef } from "../services/use-subscription-ref.js";
import { dialogOptions } from "./dialog-options.js";
import { DialogView } from "./dialog-view.js";

type View = (props: Readonly<DialogProps>) => unknown;

/** The dialogs' host: draws the shown dialog over the page. */
export function DialogHost({ view, options }: DialogHostProps) {
  const service = useService(DialogStore);
  const state = useSubscriptionRef(service?.state);
  const title = options?.title;
  const submitLabel = options?.submitLabel;
  const cancelLabel = options?.cancelLabel;
  hookRuntime.useEffect(() => {
    if (!service) {
      return;
    }
    if (view === undefined && service.state.value.context !== undefined) {
      return;
    }
    return service.render(
      (view ?? DialogView) as never,
      dialogOptions(title, submitLabel, cancelLabel),
    );
  }, [service, view, title, submitLabel, cancelLabel]);
  const shown = service && state ? shownDialog(service, state) : undefined;
  if (!shown || typeof document === "undefined") {
    return nothing;
  }
  const View = ((state?.context?.view as View | undefined) ?? view ?? DialogView) as View;
  return View(shown);
}

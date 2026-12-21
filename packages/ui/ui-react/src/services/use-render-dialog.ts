import type { DialogOptions } from "@efkit/ui/dialog";
import { DialogService } from "@efkit/ui/dialog";
import { useEffect } from "react";
import { dialogOptions } from "./dialog-options.js";
import { useService } from "./use-service.js";

/**
 * Sets the dialog view while the component is mounted, restoring what was there before on
 * unmount. `options` say what every dialog says, which a call's options override.
 */
export function useRenderDialog<V>(view: V, options?: DialogOptions): void {
  const service = useService(DialogService);
  const title = options?.title;
  const submitLabel = options?.submitLabel;
  const cancelLabel = options?.cancelLabel;
  useEffect(() => {
    if (!service) {
      return;
    }
    return service.render(view, dialogOptions(title, submitLabel, cancelLabel));
  }, [service, view, title, submitLabel, cancelLabel]);
}

import type { DialogOptions } from "@efkit/ui/dialog";
import { hookRuntime } from "@efkit/ui-platform-lit/hooks";
import { DialogStore } from "@efkit/ui/dialog";
import { useService } from "../services/use-service.js";
import { dialogOptions } from "./dialog-options.js";

/**
 * Sets the dialog view while the component is mounted, restoring what was there before on
 * unmount. `options` say what every dialog says, which a call's options override.
 */
export function useRenderDialog<V>(view: V, options?: DialogOptions): void {
  const service = useService(DialogStore);
  const title = options?.title;
  const submitLabel = options?.submitLabel;
  const cancelLabel = options?.cancelLabel;
  hookRuntime.useEffect(() => {
    if (!service) {
      return;
    }
    return service.render(view, dialogOptions(title, submitLabel, cancelLabel));
  }, [service, view, title, submitLabel, cancelLabel]);
}

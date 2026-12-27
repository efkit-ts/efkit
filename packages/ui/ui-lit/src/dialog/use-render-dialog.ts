import type { DialogOptions } from "@efkit/ui/dialog";
import { hookRuntime } from "@efkit/ui-platform-lit/hooks";
import { DialogStore } from "@efkit/ui/dialog";
import { useService } from "../services/use-service.js";
import { RenderDialogController } from "./render-dialog-controller.js";

/**
 * Sets the dialog view while the component is mounted, restoring what was there before on
 * unmount. `options` say what every dialog says, which a call's options override.
 */
export function useRenderDialog<V>(view: V, options?: DialogOptions): void {
  const service = useService(DialogStore);
  const controller = hookRuntime.controller(() => new RenderDialogController());
  controller.configure(service, view, options);
}

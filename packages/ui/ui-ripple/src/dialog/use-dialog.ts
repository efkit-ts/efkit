import type { Dialog } from "@efkit/ui/dialog";
import { DialogService, dialogOf } from "@efkit/ui/dialog";
import { useService } from "../services/use-service.js";

/**
 * The page's dialogs: `alert`, `confirm` and `prompt`, each an Effect with `promise()` for an
 * event handler. Resolves the page's `DialogService`, falling back to the browser's own dialogs.
 */
export function useDialog(): Dialog {
  return useService(DialogService) ?? dialogOf();
}

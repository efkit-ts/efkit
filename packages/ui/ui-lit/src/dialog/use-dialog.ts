import type { Dialog } from "@efkit/ui/dialog";
import { DialogService, dialogOf } from "@efkit/ui/dialog";
import { useService } from "../services/use-service.js";

/** The page's dialogs: `alert`, `confirm` and `prompt`, falling back to the browser's own. */
export function useDialog(): Dialog {
  return useService(DialogService) ?? dialogOf();
}

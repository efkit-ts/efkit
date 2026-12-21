import { Context } from "effect";
import type { DialogServiceShape } from "../types/dialog.js";

/**
 * The page's dialog service: one per page, provided by `dialogLayer`, with the queue and view
 * context in one `SubscriptionRef`.
 */
export class DialogService extends Context.Service<DialogService, DialogServiceShape>()(
  "efkit/ui/DialogService",
) {}

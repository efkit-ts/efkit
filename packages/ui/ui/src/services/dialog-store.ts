import { Context } from "effect";
import type { DialogStoreShape } from "../types/dialog.js";

/** The page's dialog state context, provided in the page Layer for the host and hooks. */
export class DialogStore extends Context.Service<DialogStore, DialogStoreShape>()(
  "efkit/ui/DialogStore",
) {}

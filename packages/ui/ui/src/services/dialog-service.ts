import { Context, Effect, Layer } from "effect";
import type { Dialog } from "../types/dialog.js";
import { createDialogStore } from "./create-dialog-store.js";
import { dialogOf } from "./dialog-of.js";
import { DialogStore } from "./dialog-store.js";

/** The page's dialog service: `alert`, `confirm` and `prompt`, backed by the dialog store. */
export class DialogService extends Context.Service<DialogService, Dialog>()(
  "efkit/ui/DialogService",
) {
  /** Builds the page's dialog service and its state store. */
  static layer(): Layer.Layer<DialogService> {
    const storeLayer = Layer.sync(DialogStore, () => createDialogStore());
    const serviceLayer = Layer.effect(
      DialogService,
      Effect.map(DialogStore, (store) => dialogOf(store)),
    );
    return Layer.provideMerge(serviceLayer, storeLayer);
  }
}

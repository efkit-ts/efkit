import { createToken } from "@efkit/core/contracts";
import type { UiLayoutDefinition, UiPageDefinition, UiSlotDefinition } from "../types/ui.js";

export const uiMetadata = {
  page: createToken<UiPageDefinition>("ui:page"),
  layout: createToken<UiLayoutDefinition>("ui:layout"),
  slot: createToken<UiSlotDefinition>("ui:slot"),
};

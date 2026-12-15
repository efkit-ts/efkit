import { createToken } from "@efkit/core/contracts";
import type { UiLayoutDefinition, UiPageDefinition } from "../types/ui.js";

export const uiMetadata = {
  page: createToken<UiPageDefinition>("ui:page"),
  layout: createToken<UiLayoutDefinition>("ui:layout"),
};

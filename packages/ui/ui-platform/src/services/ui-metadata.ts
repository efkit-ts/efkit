import { createToken } from "@efkit/core/contracts";
import type {
  UiErrorPageDefinition,
  UiLayoutDefinition,
  UiPageDefinition,
  UiSlotDefinition,
} from "../types/ui.js";
import type { ActionDefinition } from "./server-action.js";

export const metadataTokens = {
  page: createToken<UiPageDefinition>("ui:page"),
  layout: createToken<UiLayoutDefinition>("ui:layout"),
  slot: createToken<UiSlotDefinition>("ui:slot"),
  action: createToken<ActionDefinition>("ui:action"),
  errorPages: createToken<readonly UiErrorPageDefinition[]>("ui:error-pages"),
};

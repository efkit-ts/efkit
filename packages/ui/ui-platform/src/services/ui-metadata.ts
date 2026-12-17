import type { Schema } from "effect";
import { createToken } from "@efkit/core/contracts";
import type {
  UiErrorPageDefinition,
  UiLayoutDefinition,
  UiPageDefinition,
  UiSlotDefinition,
} from "../types/ui.js";

export const metadataTokens = {
  page: createToken<UiPageDefinition>("ui:page"),
  layout: createToken<UiLayoutDefinition>("ui:layout"),
  slot: createToken<UiSlotDefinition>("ui:slot"),
  action: createToken<Schema.Constraint>("ui:action"),
  errorPages: createToken<readonly UiErrorPageDefinition[]>("ui:error-pages"),
};

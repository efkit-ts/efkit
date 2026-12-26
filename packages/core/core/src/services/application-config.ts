import * as Context from "effect/Context";
import type { ApplicationSettings } from "../types/configuration.js";

export const ApplicationConfig = Context.Reference<ApplicationSettings>("efkit/ApplicationConfig", {
  defaultValue: () => Object.freeze({}),
});

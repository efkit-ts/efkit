import { Context } from "effect";
import type { ApplicationSettings } from "../types/configuration.js";

export const ApplicationConfig = Context.Reference<ApplicationSettings>("efkit/ApplicationConfig", {
  defaultValue: () => Object.freeze({}),
});

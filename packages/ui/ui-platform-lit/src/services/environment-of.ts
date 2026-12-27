import type { Environment } from "@efkit/ui-platform";
import type { LevelHost } from "../types/level.js";
import { LitUiEnvironment } from "./lit-environment.js";

/** The Effect environment of a host: the browser runtime, or the server level bound to it. */
export function environmentOf(host: LevelHost): Environment | undefined {
  return LitUiEnvironment.client()?.environment ?? host.__efkitLevel?.environment;
}

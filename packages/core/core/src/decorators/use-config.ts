import { applyDecorators } from "@efkit/utils";
import type { ConfigAdapter } from "../contracts/abstracts/config-adapter.js";
import type { AdapterDefinition } from "../types/adapter.js";
import type { ModuleClass, Token } from "../types/core.js";
import type { UseConfigOptions } from "../types/use-config.js";
import { ConfigModule } from "../modules/config.module.js";
import { DotenvConfigAdapter } from "../services/dotenv-config-adapter.js";
import { UseLayer } from "./use-layer.js";
import { UseModule } from "./use-module.js";

function isDefinition(adapter: unknown): adapter is AdapterDefinition<ConfigAdapter> {
  return (
    typeof adapter === "object" && adapter !== null && "token" in adapter && "provider" in adapter
  );
}

/**
 * Declares how the root module's application settings load: the adapter's raw values pass the
 * optional schema, then `use` merges them over the settings `createApplication` received.
 */
export function UseConfig<Env>(options: UseConfigOptions<Env>): (target: ModuleClass) => void {
  if (typeof options !== "object" || options === null || typeof options.use !== "function") {
    throw new TypeError("UseConfig requires options with a use generator");
  }
  const selected = options.adapter ?? DotenvConfigAdapter;
  const adapter: Token<ConfigAdapter> = isDefinition(selected) ? selected.token : selected;
  let registered: ((target: ModuleClass) => void)[] = [];
  if (isDefinition(selected)) {
    registered = [UseLayer(selected.provider)];
  } else if (typeof selected === "function") {
    registered = [UseLayer(selected as new () => ConfigAdapter)];
  }
  return applyDecorators(
    ...registered,
    UseModule(
      ConfigModule.configure({
        adapter,
        ...(options.schema === undefined ? {} : { schema: options.schema }),
        use: options.use,
      }),
    ),
  );
}

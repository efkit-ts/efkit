import type {
  ConfiguredModule,
  ModuleClass,
  ModuleContext,
  TypedToken,
} from "@efkit/core/contracts";
import type { EntityManager } from "@mikro-orm/core";
import { createToken, Module, serviceKey } from "@efkit/core";
import { defaultConnection } from "./contracts/consts/default-connection.js";
import { assertConnectionName } from "./runtime/connection-name.js";
import { requestManagerKey } from "./runtime/request-manager-key.js";

type ConnectionModule = ModuleClass & {
  readonly manager: TypedToken<EntityManager>;
  configure(): ConfiguredModule<ModuleClass, boolean>;
};

const modules = new Map<string, ConnectionModule>();

export function connectionModule(name: string = defaultConnection): ConnectionModule {
  assertConnectionName(name);
  let module = modules.get(name);
  if (!module) {
    const bridge = createToken<EntityManager>(`efkit/mikro-orm/manager/${name}/bridge`);
    @Module()
    class MikroOrmConnection {
      static readonly manager = createToken<EntityManager>(
        `efkit/mikro-orm/manager/${name}/for-repositories`,
      );

      static configure(): ConfiguredModule<typeof MikroOrmConnection, boolean> {
        return { module: MikroOrmConnection, options: true };
      }

      onStartupInit(module: ModuleContext<boolean>) {
        const registrations = module.uses.filter((use) => use.options === true);
        const registration = registrations[0];
        if (!registration) {
          throw new Error(`No UseMikroOrm registers the mikro-orm connection: ${name}`);
        }
        if (registrations.length > 1) {
          throw new Error(`Duplicate mikro-orm connection: ${name}`);
        }
        module.useLayer(
          {
            token: bridge,
            lifetime: "request",
            *use() {
              return yield* serviceKey(requestManagerKey(name));
            },
          },
          registration,
        );
        module.useLayer({
          token: MikroOrmConnection.manager,
          lifetime: "request",
          *use() {
            return yield* serviceKey(bridge);
          },
        });
      }
    }
    Object.defineProperty(MikroOrmConnection, "name", {
      value: `efkit/mikro-orm/connection/${name}`,
    });
    module = MikroOrmConnection;
    modules.set(name, module);
  }
  return module;
}

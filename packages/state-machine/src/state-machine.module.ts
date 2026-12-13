import type { ConfiguredModule } from "@efkit/core";
import type { ModuleContext, ModuleLifecycle } from "@efkit/core/contracts";
import { Module, serviceKey } from "@efkit/core";
import { EventModule } from "@efkit/events";
import type { StateMachineModuleOptions } from "./types/state-machine.js";

/** Builds each registered machine in the scope of the module that registered it, bound to that registration's tracker. */
@Module({ deps: [EventModule] })
export class StateMachineModule implements ModuleLifecycle<StateMachineModuleOptions> {
  static configure(
    options: StateMachineModuleOptions,
  ): ConfiguredModule<typeof StateMachineModule, StateMachineModuleOptions> {
    return { module: StateMachineModule, options };
  }

  onStartupInit(module: ModuleContext<StateMachineModuleOptions>) {
    for (const use of module.uses) {
      const { machines, tracker } = use.options ?? {};
      if (machines === undefined || tracker === undefined) {
        continue;
      }
      for (const machine of machines) {
        module.useLayer(
          {
            token: machine,
            *use() {
              return new machine({ tracker: yield* serviceKey(tracker) });
            },
          },
          use,
        );
      }
    }
  }
}

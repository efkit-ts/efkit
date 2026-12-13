import type { UseChangeTrackerOptions } from "@efkit/change-tracker";
import type { Lazy } from "@efkit/core";
import type { ModuleClass } from "@efkit/core/contracts";
import type { HandlerClass } from "@efkit/events";
import {
  changeMetadata,
  ChangeTrackerService,
  UseChangeMiddleware,
  UseChangeTracker,
} from "@efkit/change-tracker";
import { UseModule, createToken } from "@efkit/core";
import { createDecorator, metadata } from "@efkit/core/extension";
import type { MachineToken, UseStateMachineOptions } from "../types/state-machine.js";
import { VerifyTransitions } from "../middleware/verify-transitions.js";
import { StateMachineModule } from "../state-machine.module.js";

function isMachine(value: unknown): value is MachineToken {
  return (
    typeof value === "function" &&
    Array.isArray((value as { events?: unknown }).events) &&
    Array.isArray((value as { pairs?: unknown }).pairs)
  );
}

/** Rejects a handler that waits for no event of `machine`, or for more than one per notification. */
function checkHandlers(machine: MachineToken, handlers: readonly HandlerClass[]): void {
  const events = new Set<unknown>(machine.events);
  for (const handler of handlers) {
    const declared = [
      ...(metadata.get(changeMetadata.events, handler) ?? []),
      ...(metadata.get(changeMetadata.allOf, handler) ?? []),
    ];
    if (declared.length === 0) {
      throw new Error(`${handler.name} is registered with @UseStateMachine without @OnChange`);
    }
    if (metadata.has(changeMetadata.allOf, handler)) {
      throw new Error(
        `${handler.name} declares @OnAllOf: a dispatch notifies one transition at a time, so subscribe with @OnChange`,
      );
    }
    if (declared.some((token) => !events.has(token))) {
      throw new Error(
        `${handler.name} subscribes to an event the ${machine.entity.name} machine does not define`,
      );
    }
  }
}

/** The options of a registration, once its machine and they are checked. */
function check(
  machine: MachineToken,
  options: Lazy<UseStateMachineOptions>,
): UseStateMachineOptions {
  if (!isMachine(machine)) {
    throw new TypeError("UseStateMachine takes a machine from defineStateMachine");
  }
  if (!options.known) {
    throw new TypeError(
      "UseStateMachine takes plain options: it reads handlers and verify when it is decorated",
    );
  }
  const { handlers, verify } = options.known.value;
  if (
    !Array.isArray(handlers) ||
    handlers.some((handler) => typeof handler?.prototype?.handle !== "function")
  ) {
    throw new TypeError("UseStateMachine requires an array of handler classes");
  }
  if (verify !== undefined && typeof verify !== "boolean") {
    throw new TypeError("UseStateMachine verify must be a boolean");
  }
  checkHandlers(machine, handlers);
  return options.known.value;
}

/** The machines each module's verifying registrations declare: a module registers the check once. */
const verifying = new WeakMap<ModuleClass, MachineToken[]>();

/** Declares the transition check with `machine` among the machines the module's registrations verify. */
function declareVerification(machine: MachineToken): (target: ModuleClass) => void {
  return (target) => {
    const machines = verifying.get(target);
    if (machines !== undefined) {
      machines.push(machine);
      return;
    }
    const declared = [machine];
    verifying.set(target, declared);
    UseChangeMiddleware({ middleware: VerifyTransitions, parameters: declared })(target);
  };
}

const useStateMachine = createDecorator<UseStateMachineOptions, MachineToken>({
  name: "UseStateMachine",
  input: "statics-first",
  decorate: (options, machine) => {
    const { handlers, verify, middleware, errorHandlers } = check(machine, options);
    // The registration's handlers get a tracker of their own: only a dispatch notifies them.
    const tracker = createToken<ChangeTrackerService>(
      `state-machine/tracker:${machine.entity.name}`,
    );
    const tracked: UseChangeTrackerOptions = {
      handlers,
      tracker,
      ...(middleware === undefined ? {} : { middleware }),
      ...(errorHandlers === undefined ? {} : { errorHandlers }),
    };
    return [
      UseModule(StateMachineModule.configure({ machine, tracker })),
      UseChangeTracker(tracked),
      ...(verify ? [declareVerification(machine)] : []),
    ];
  },
});

/**
 * `@UseStateMachine(machine, { handlers, verify? })` registers a machine and
 * the handlers of its commands' events. Resolve the machine with
 * `serviceKey(orderFlow)`; its handlers are notified only by its dispatch.
 * Stack it to register another machine, with handlers of its own.
 *
 * @example
 * @Module()
 * @UseStateMachine(orderFlow, { handlers: [ChargePayments] })
 * class OrdersModule {}
 */
export function UseStateMachine(machine: MachineToken, options: UseStateMachineOptions) {
  return useStateMachine(machine, options);
}

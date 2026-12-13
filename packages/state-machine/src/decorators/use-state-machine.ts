import type { UseChangeTrackerOptions } from "@efkit/change-tracker";
import {
  changeMetadata,
  ChangeTrackerService,
  UseChangeMiddleware,
  UseChangeTracker,
} from "@efkit/change-tracker";
import { UseModule, createToken } from "@efkit/core";
import { createDecorator, metadata } from "@efkit/core/extension";
import type { UseStateMachineOptions } from "../types/state-machine.js";
import { VerifyTransitions } from "../middleware/verify-transitions.js";
import { StateMachineModule } from "../state-machine.module.js";

function check(options: UseStateMachineOptions): UseStateMachineOptions {
  const { machines, handlers, verify } = options;
  if (!Array.isArray(machines) || machines.some((machine) => !isMachine(machine))) {
    throw new TypeError("UseStateMachine requires an array of machines from defineStateMachine");
  }
  if (
    !Array.isArray(handlers) ||
    handlers.some((handler) => typeof handler?.prototype?.handle !== "function")
  ) {
    throw new TypeError("UseStateMachine requires an array of handler classes");
  }
  if (verify !== undefined && typeof verify !== "boolean") {
    throw new TypeError("UseStateMachine verify must be a boolean");
  }
  const events = new Set<unknown>(machines.flatMap((machine) => machine.events));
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
        `${handler.name} subscribes to an event no machine of this registration defines`,
      );
    }
  }
  return options;
}

function isMachine(value: unknown): value is UseStateMachineOptions["machines"][number] {
  return (
    typeof value === "function" &&
    Array.isArray((value as { events?: unknown }).events) &&
    Array.isArray((value as { pairs?: unknown }).pairs)
  );
}

const useStateMachine = createDecorator<UseStateMachineOptions, undefined, UseStateMachineOptions>({
  name: "UseStateMachine",
  input: "options-first",
  check,
  decorate: (options) => {
    if (!options.known) {
      throw new TypeError(
        "UseStateMachine takes plain options: it reads machines and verify when it is decorated",
      );
    }
    const { machines, handlers, verify, middleware, errorHandlers } = options.known.value;
    // The registration's handlers get a tracker of their own: only a dispatch notifies them.
    const tracker = createToken<ChangeTrackerService>(
      `state-machine/tracker:${machines.map((machine) => machine.entity.name).join(",")}`,
    );
    const tracked: UseChangeTrackerOptions = {
      handlers,
      tracker,
      ...(middleware === undefined ? {} : { middleware }),
      ...(errorHandlers === undefined ? {} : { errorHandlers }),
    };
    return [
      UseModule(StateMachineModule.configure({ machines, tracker })),
      UseChangeTracker(tracked),
      ...(verify
        ? [UseChangeMiddleware({ middleware: VerifyTransitions, parameters: machines })]
        : []),
    ];
  },
});

/**
 * `@UseStateMachine({ machines, handlers, verify? })` registers a machine and
 * the handlers of its commands' events. Resolve a machine with
 * `serviceKey(orderFlow)`; its handlers are notified only by its dispatch.
 *
 * @example
 * @Module()
 * @UseStateMachine({ machines: [orderFlow], handlers: [ChargePayments] })
 * class OrdersModule {}
 */
export function UseStateMachine(options: UseStateMachineOptions) {
  return useStateMachine(options);
}

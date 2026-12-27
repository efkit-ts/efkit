import type { EventContext } from "../types/events.js";

function copyContext(own: object, parent: EventContext<unknown>): object {
  return Object.create(parent, Object.getOwnPropertyDescriptors(own)) as object;
}

function adoptContext(own: object, parent: EventContext<unknown>): object {
  return Object.assign(Object.create(parent), own);
}

/** Context inheritance helpers shared by dispatch selection and route execution. */
export const eventContext = { copyContext, adoptContext } as const;

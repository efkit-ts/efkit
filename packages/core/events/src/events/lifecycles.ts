import type {
  EventLifecycle,
  EventLifecycles,
  EventModuleOptions,
  HandlerClass,
} from "../types/events.js";

function validate(lifecycle: EventLifecycle): void {
  const stages = [...lifecycle.before, ...lifecycle.after];
  if (stages.some((stage) => !stage.trim()) || new Set(stages).size !== stages.length) {
    throw new Error("Event lifecycle stages must be nonempty and unique");
  }
}

export function eventLifecycles(options: readonly EventModuleOptions[]): EventLifecycles {
  const declarations = options.flatMap((option) => (option.lifecycle ? [option.lifecycle] : []));
  for (const lifecycle of declarations) {
    validate(lifecycle);
  }
  const global = options.flatMap((option) =>
    option.handlers === undefined && option.lifecycle ? [option.lifecycle] : [],
  );
  const fallback = global[0] ?? { before: [], after: [] };
  if (global.some((lifecycle) => lifecycle !== fallback)) {
    throw new Error("Conflicting EventModule lifecycle declarations");
  }

  const handlers = new Map<HandlerClass, EventLifecycle>();
  for (const option of options) {
    const lifecycle = option.lifecycle ?? fallback;
    for (const handler of option.handlers ?? []) {
      const previous = handlers.get(handler);
      if (previous && previous !== lifecycle) {
        throw new Error(`Conflicting event lifecycles for ${handler.name}`);
      }
      handlers.set(handler, lifecycle);
    }
  }
  return { fallback, handlers, declarations: new Set([fallback, ...declarations]) };
}

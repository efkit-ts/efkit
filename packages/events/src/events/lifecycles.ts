import type {
  EventLifecycle,
  EventLifecycles,
  EventModuleOptions,
  HandlerClass,
} from "../types/events.js";

function sameStages(left: EventLifecycle, right: EventLifecycle): boolean {
  return (
    JSON.stringify(left.before) === JSON.stringify(right.before) &&
    JSON.stringify(left.after) === JSON.stringify(right.after)
  );
}

function validate(lifecycle: EventLifecycle): void {
  if (lifecycle.scope !== undefined && lifecycle.scope !== "handlers") {
    throw new TypeError("Invalid event lifecycle scope");
  }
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
  const global = declarations.filter((lifecycle) => lifecycle.scope !== "handlers");
  const fallback = global[0] ?? { before: [], after: [] };
  if (global.some((lifecycle) => !sameStages(lifecycle, fallback))) {
    throw new Error("Conflicting EventModule lifecycle declarations");
  }

  const handlers = new Map<HandlerClass, EventLifecycle>();
  const stageNames = new Set([...fallback.before, ...fallback.after]);
  for (const option of options) {
    const lifecycle = option.lifecycle?.scope === "handlers" ? option.lifecycle : fallback;
    for (const stage of [...lifecycle.before, ...lifecycle.after]) {
      stageNames.add(stage);
    }
    for (const handler of option.handlers ?? []) {
      const previous = handlers.get(handler);
      if (previous && !sameStages(previous, lifecycle)) {
        throw new Error(`Conflicting event lifecycles for ${handler.name}`);
      }
      handlers.set(handler, lifecycle);
    }
  }
  return { fallback, handlers, stageNames };
}

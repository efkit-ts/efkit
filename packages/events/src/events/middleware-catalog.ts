import type { MetadataReader, ModuleClass, ServiceClass } from "@effex/core/contracts";
import type { EventLifecycle, MiddlewareClass, StageMethod } from "../types/events.js";
import { methodsFor } from "./methods-for.js";

export function middlewareCatalog(metadata: MetadataReader) {
  const services = new Map<ServiceClass, Set<ModuleClass>>();
  const addService = (service: ServiceClass, owner: ModuleClass): void => {
    const owners = services.get(service) ?? new Set();
    owners.add(owner);
    services.set(service, owners);
  };
  const methodsByMiddleware = new Map<
    MiddlewareClass,
    Map<EventLifecycle, Map<string, StageMethod[]>>
  >();
  const methods = (item: MiddlewareClass, owner: ModuleClass): void => {
    addService(item, owner);
    if (methodsByMiddleware.has(item)) {
      return;
    }
    const declared = methodsFor(item, metadata);
    if (!declared.length) {
      throw new Error(`${item.name} has no @OnStage methods`);
    }
    const indexed = new Map<EventLifecycle, Map<string, StageMethod[]>>();
    for (const method of declared) {
      const stages = indexed.get(method.lifecycle) ?? new Map<string, StageMethod[]>();
      const group = stages.get(method.stage) ?? [];
      group.push(method);
      stages.set(method.stage, group);
      indexed.set(method.lifecycle, stages);
    }
    methodsByMiddleware.set(item, indexed);
  };
  return { services, addService, methodsByMiddleware, methods };
}

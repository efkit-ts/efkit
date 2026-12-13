import type { Class, ModuleClass, ModuleGraph } from "@efkit/core/contracts";
import type { HttpPayloadOptions, HttpUse } from "@efkit/http";
import { documentation } from "@efkit/core";
import { HttpModule, registeredRoutes } from "@efkit/http";
import type { HttpDeclaration } from "./declarations.js";
import { schemaMetadata } from "../metadata/metadata-keys.js";

export function readHttpDeclarations(
  graph: ModuleGraph,
  owner?: ModuleClass,
  exclude?: (handler: Class) => boolean,
): readonly HttpDeclaration[] {
  const { metadata } = graph;
  const uses = graph.uses.filter(
    (use): use is HttpUse => use.module === HttpModule && !use.deferred,
  );
  return Object.freeze(
    registeredRoutes(uses, metadata)
      .filter((route) => (!owner || route.owner === owner) && !exclude?.(route.handler))
      .map(({ handler, method, path }) =>
        Object.freeze({
          handlerName: handler.name,
          method,
          path,
          payload:
            HttpModule.getPayload(handler, metadata) ??
            (metadata.get(schemaMetadata.payload, handler) as HttpPayloadOptions | undefined),
          responses: Object.freeze(
            (metadata.get(schemaMetadata.responses, handler) ?? []).map(({ status, model }) =>
              Object.freeze({ ...(status === undefined ? {} : { status }), model }),
            ),
          ),
          operation: metadata.get(documentation.operation, handler),
        }),
      ),
  );
}

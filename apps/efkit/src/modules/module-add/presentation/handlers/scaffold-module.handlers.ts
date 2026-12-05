import { serviceKey } from "@efkit/core";
import { Effect } from "effect";
import type { ModuleAddRequest } from "../../../../contracts/dtos/scaffold.dto.js";
import { ModuleScaffolder } from "../../../../contracts/abstracts/module-scaffolder.abstract.js";

export class ScaffoldModule {
  handle(request: ModuleAddRequest) {
    return Effect.gen(function* () {
      const scaffolder = yield* serviceKey(ModuleScaffolder);
      return yield* scaffolder.addModule(request.input);
    });
  }
}

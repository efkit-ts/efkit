import { Command } from "@efkit/cli";
import { createChainHandler } from "@efkit/events/chain";
import { Operation } from "@efkit/schema";
import { Payload } from "@efkit/schema/cli";
import { moduleAddFields } from "../consts/module-add-fields.consts.js";
import { ResolveDatabaseOptions } from "./resolve-database-options.handlers.js";
import { ResolveModuleOptions } from "./resolve-module-options.handlers.js";
import { ScaffoldModule } from "./scaffold-module.handlers.js";

export const ModuleAddHandler = createChainHandler(
  ResolveModuleOptions,
  ResolveDatabaseOptions,
  ScaffoldModule,
);
Command({ command: "module:add" })(ModuleAddHandler);
Operation({ description: "Add a module to an Efkit application." })(ModuleAddHandler);
Payload(moduleAddFields)(ModuleAddHandler);

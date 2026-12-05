import { Command, Doc } from "@efkit/cli";
import { createChainHandler } from "@efkit/events/chain";
import { Payload } from "@efkit/schema/cli";
import { moduleAddFields } from "../consts/module-add-fields.consts.js";
import { ResolveModuleOptions } from "./resolve-module-options.handlers.js";
import { ScaffoldModule } from "./scaffold-module.handlers.js";

export const ModuleAddHandler = createChainHandler(ResolveModuleOptions, ScaffoldModule);
Command({ command: "module:add" })(ModuleAddHandler);
Doc("Add a module to an Efkit application.")(ModuleAddHandler);
Payload(moduleAddFields)(ModuleAddHandler);

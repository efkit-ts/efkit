import type { ModuleClass } from "@effex/core/contracts";
import type { Flag } from "effect/cli";
import type { CommandModel } from "./command.js";

export interface CommandFlags {
  readonly [key: string]: Flag.Flag<unknown> | CommandFlags;
}

export interface CommandBinding {
  readonly model: CommandModel;
  readonly event: symbol;
  readonly owner: ModuleClass;
  readonly flags: CommandFlags;
}

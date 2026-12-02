import type { ModuleClass } from "@effex/core/contracts";
import type { Flag } from "effect/cli";

export interface CommandFlags {
  readonly [key: PropertyKey]: Flag.Flag<unknown> | CommandFlags;
}

export interface CommandBinding {
  readonly model: { readonly command: string; readonly doc?: string };
  readonly event: symbol;
  readonly owner: ModuleClass;
  readonly flags: CommandFlags;
}

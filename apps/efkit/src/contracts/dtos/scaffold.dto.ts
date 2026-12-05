import type { CapabilitySpec } from "./capability.dto.js";

export interface ScaffoldInput {
  readonly name: string;
  readonly spec: CapabilitySpec;
  readonly adapter: string;
  readonly efkitSource?: string | undefined;
  readonly install: boolean;
  readonly force: boolean;
}

export interface ModuleAddRequest {
  readonly input: ScaffoldInput;
  readonly database: string | undefined;
  readonly connection: string | undefined;
}

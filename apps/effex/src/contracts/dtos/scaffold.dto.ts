import type { CapabilitySpec } from "./capability.dto.js";

export interface ScaffoldInput {
  readonly name: string;
  readonly spec: CapabilitySpec;
  readonly adapter: string;
  readonly effexSource?: string | undefined;
  readonly install: boolean;
  readonly force: boolean;
}

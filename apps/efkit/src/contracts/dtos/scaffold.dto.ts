import type { CapabilitySpec } from "./capability.dto.js";

export interface ScaffoldInput {
  readonly name: string;
  readonly spec: CapabilitySpec;
  readonly adapter: string;
  readonly efkitSource?: string | undefined;
  readonly install: boolean;
  readonly force: boolean;
  /** The connection the module's repository uses; omitted, the module gets no database files. */
  readonly database?: DatabaseChoice | undefined;
}

export type DatabaseOrm = "mikro-orm" | "typeorm" | "drizzle";

export interface DatabaseChoice {
  readonly orm: DatabaseOrm;
  readonly connection: string;
  /** The connection already has files in the project; the module only adds its entity to them. */
  readonly existing: boolean;
}

export interface ModuleAddRequest {
  readonly input: ScaffoldInput;
  readonly database: string | undefined;
  readonly connection: string | undefined;
}

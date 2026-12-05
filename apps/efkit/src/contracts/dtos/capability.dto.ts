export type Capability =
  | "http"
  | "events"
  | "messaging"
  | "rpc"
  | "client"
  | "cli"
  | "health"
  | "graphql"
  | "tasks"
  | "plain";

export interface CapabilitySpec {
  readonly capability: Capability;
  readonly adapters: readonly string[];
  readonly addable: boolean;
  readonly detect: RegExp;
  readonly template?: string;
  /** The settings section each adapter reads under the module's `"@app/<module>"` key. */
  readonly settings?: Readonly<Record<string, string>>;
}

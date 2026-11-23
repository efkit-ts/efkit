import type { InvocationResult } from "@effex/core/contracts";

export abstract class Command {
  abstract execute(): InvocationResult<void>;
}

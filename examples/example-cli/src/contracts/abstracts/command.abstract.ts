import type { InvocationResult } from "@efkit/core/contracts";

export abstract class Command {
  abstract execute(): InvocationResult<void>;
}

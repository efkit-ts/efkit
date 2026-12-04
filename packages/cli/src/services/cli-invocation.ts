import { Context } from "effect";

export interface CliInvocationOptions {
  readonly name: string;
  readonly version: string;
  readonly args: readonly string[];
}

export class CliInvocation extends Context.Service<CliInvocation, CliInvocationOptions>()(
  "efkit/cli/Invocation",
) {}

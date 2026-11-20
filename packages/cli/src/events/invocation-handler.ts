import { On } from "@effex/events";
import type { CliDispatchContext } from "../types/dispatch.js";

@On(Symbol("CLI invocation"))
export class CliInvocationHandler {
  handle(context: CliDispatchContext) {
    return context.run(context.input.args);
  }
}

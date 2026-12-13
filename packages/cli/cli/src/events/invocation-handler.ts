import type { CliDispatchContext } from "../types/dispatch.js";

export class CliInvocationHandler {
  handle(context: CliDispatchContext) {
    return context.run(context.input.args);
  }
}

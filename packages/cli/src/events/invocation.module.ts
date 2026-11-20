import { Module, UseModule } from "@effex/core";
import { EventModule } from "@effex/events";
import { CliInvocationHandler } from "./invocation-handler.js";
import { CliInvocationLifecycle } from "./invocation-lifecycle.js";

@Module()
@UseModule(EventModule, {
  handlers: [CliInvocationHandler],
  lifecycle: CliInvocationLifecycle,
})
export class CliInvocationModule {}

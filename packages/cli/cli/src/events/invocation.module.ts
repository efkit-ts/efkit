import { Module, UseModule } from "@efkit/core";
import { EventModule } from "@efkit/events";
import { CliInvocationHandler } from "./invocation-handler.js";
import { CliInvocationLifecycle } from "./invocation-lifecycle.js";

@Module({ unique: true })
@UseModule(
  EventModule.configure({
    handlers: [CliInvocationHandler],
    lifecycle: CliInvocationLifecycle,
  }),
)
export class CliInvocationModule {}

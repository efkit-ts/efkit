import { Module, UseModule } from "@efkit/core";
import { EventModule } from "@efkit/events";
import { HttpRequestHandler } from "./request-handler.js";
import { HttpRequestLifecycle } from "./request-lifecycle.js";

@Module()
@UseModule(
  EventModule.configure(() => ({
    handlers: [HttpRequestHandler],
    lifecycle: HttpRequestLifecycle,
  })),
)
export class HttpRequestModule {}

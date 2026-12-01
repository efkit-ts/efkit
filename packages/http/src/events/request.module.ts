import { Module, UseModule } from "@effex/core";
import { EventModule } from "@effex/events";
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

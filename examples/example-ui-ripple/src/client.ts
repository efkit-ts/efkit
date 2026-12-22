import { BrowserRuntime } from "@effect/platform-browser";
import { RippleBrowser } from "@efkit/ui-platform-ripple/hydration";
import { DialogService } from "@efkit/ui-ripple/dialog";
import { Effect } from "effect";
import { AppModule } from "./app.js";

BrowserRuntime.runMain(
  RippleBrowser.mount(AppModule).pipe(
    Effect.provide(RippleBrowser.layer({ services: DialogService.layer() })),
  ),
);

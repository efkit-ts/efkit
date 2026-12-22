import { BrowserRuntime } from "@effect/platform-browser";
import { ReactBrowser } from "@efkit/ui-platform-react/hydration";
import { DialogService } from "@efkit/ui-react/dialog";
import { Effect } from "effect";
import { AppModule } from "./app.js";

BrowserRuntime.runMain(
  ReactBrowser.mount(AppModule).pipe(
    Effect.provide(ReactBrowser.layer({ services: DialogService.layer() })),
  ),
);

import { Module, UseLayer } from "@efkit/core";
import { UseUi } from "@efkit/ui-platform";
import { BumpAction } from "./actions/bump.handler.actions.js";
import { CounterService } from "./services/counter.service.js";

@Module()
@UseLayer(CounterService)
@UseUi("/counter", { routes: "./pages/*.ts", actions: [BumpAction] })
export class CounterModule {}

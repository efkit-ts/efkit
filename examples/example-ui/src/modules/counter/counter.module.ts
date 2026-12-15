import { Module, UseLayer } from "@efkit/core";
import { CounterService } from "./services/counter.service.js";

@Module()
@UseLayer(CounterService)
export class CounterModule {}

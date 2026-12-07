import { Module, UseModule } from "@efkit/core";

import { SampleModule } from "./modules/sample/sample.module.js";
@Module()
@UseModule(SampleModule)
export class AppModule {}

import { Module } from "@efkit/core";

import { UseHttp } from "@efkit/http";
import { ListSampleHandler } from "./presentation/handlers/list-sample.handlers.js";
@Module()
@UseHttp({ handlers: [ListSampleHandler] })
export class SampleModule {}

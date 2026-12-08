import { Module, UseLayer } from "@efkit/core";

import { UseMessaging } from "@efkit/messaging";
import { CustomSampleMessagingAdapter } from "./infrastructure/adapters/custom-messaging.adapters.js";
@Module()
@UseLayer(CustomSampleMessagingAdapter)
@UseMessaging({ adapter: CustomSampleMessagingAdapter, handlers: [] })
export class SampleModule {}

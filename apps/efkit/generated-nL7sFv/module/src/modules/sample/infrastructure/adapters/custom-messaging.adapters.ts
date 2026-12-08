import type { MessagingAdapter } from "@efkit/messaging";
import { NotImplemented } from "../../domain/errors/not-implemented.errors.js";

export class CustomSampleMessagingAdapter implements MessagingAdapter {
  consume(): never {
    throw new NotImplemented();
  }
}

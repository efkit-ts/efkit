import type { ChannelAllHandler, ChannelHandler, ChannelHook } from "@efkit/ui-react/channel";
import { ALL_EVENTS } from "@efkit/ui-react/channel";

export interface PaymentEvents {
  readonly completed: { readonly id: string };
  readonly failed: { readonly message: string };
}

export interface ChannelProbeProps {
  readonly useEvents: ChannelHook<PaymentEvents>;
  readonly onCompleted?: ChannelHandler<PaymentEvents["completed"]> | undefined;
  readonly onFailed?: ChannelHandler<PaymentEvents["failed"]> | undefined;
  readonly onAll?: ChannelAllHandler<PaymentEvents> | undefined;
}

export function ChannelProbe({ useEvents, onCompleted, onFailed, onAll }: ChannelProbeProps) {
  useEvents("completed", onCompleted ?? (() => {}));
  useEvents("failed", onFailed ?? (() => {}));
  useEvents(ALL_EVENTS, onAll ?? (() => {}));
  return <div>probe</div>;
}

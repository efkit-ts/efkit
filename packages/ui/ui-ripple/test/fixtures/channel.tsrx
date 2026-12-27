import type { Environment } from "@efkit/ui-platform-ripple/hydration"
import type { ChannelAllHandler, ChannelHandler, ChannelHook } from "@efkit/ui-ripple/channel"
import { RippleUiEnvironment } from "@efkit/ui-platform-ripple/hydration"
import { ALL_EVENTS } from "@efkit/ui-ripple/channel"
import type { PaymentEvents } from "./channel-types.js"

export function ChannelProbe({
	useEvents,
	environment,
	onCompleted,
	onFailed,
	onAll,
}: {
	readonly useEvents: ChannelHook<PaymentEvents>
	readonly environment: Environment
	readonly onCompleted?: ChannelHandler<PaymentEvents["completed"]> | undefined
	readonly onFailed?: ChannelHandler<PaymentEvents["failed"]> | undefined
	readonly onAll?: ChannelAllHandler<PaymentEvents> | undefined
}) @{
	RippleUiEnvironment.set(environment)
	useEvents("completed", onCompleted ?? (() => {}))
	useEvents("failed", onFailed ?? (() => {}))
	useEvents(ALL_EVENTS, onAll ?? (() => {}))
	<div>probe</div>
}

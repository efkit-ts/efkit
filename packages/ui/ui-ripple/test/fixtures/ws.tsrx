import type { Environment } from "@efkit/ui-platform-ripple/hydration"
import type { WsHandler, WsService } from "@efkit/ui-ripple/ws"
import { RippleUiEnvironment } from "@efkit/ui-platform-ripple/hydration"
import { createChannelHook } from "@efkit/ui-ripple/channel"
import { useWs } from "@efkit/ui-ripple/ws"
import { track } from "ripple"

export function WsProbe({
	token,
	eventName = "product_update:prod-42",
	onUpdate,
}: {
	readonly token: WsService
	readonly eventName?: string | undefined
	readonly onUpdate?: WsHandler | undefined
}) @{
	const { state } = useWs(token)
	const useEvents = createChannelHook(token.channel)
	const socketId = track<string | null>(null)
	const eventId = track<string | null>(null)
	const update = track("")

	useEvents("connected", (event) => {
		const data = event.data as { readonly socketId: string }
		socketId.value = data.socketId
		eventId.value = event.id
	})
	useEvents(
		eventName,
		onUpdate ??
			((event) => {
				const data = event.data as { readonly name?: string }
				const id = event.name.split(":")[1] ?? ""
				update.value = `${id}:${data.name ?? ""}`
			}),
	)

	<div>
		<span class="ws-status">{state.value.status}</span>
		<span class="ws-socket">{socketId.value ?? ""}</span>
		<span class="ws-event">{eventId.value ?? ""}</span>
		<span class="ws-update">{update.value}</span>
	</div>
}

export function WsProbeIn({
	token,
	eventName,
	onUpdate,
	environment,
}: {
	readonly token: WsService
	readonly eventName?: string | undefined
	readonly onUpdate?: WsHandler | undefined
	readonly environment: Environment
}) @{
	RippleUiEnvironment.set(environment)
	<WsProbe token={token} eventName={eventName} onUpdate={onUpdate} />
}

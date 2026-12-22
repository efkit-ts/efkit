import type { Environment } from "@efkit/ui-platform-ripple/hydration";
import { RippleUiEnvironment } from "@efkit/ui-platform-ripple/hydration";
import type { WsHandler, WsService } from "@efkit/ui-ripple/ws";
import { useWs, useWsEvent, useWsEvents } from "@efkit/ui-ripple/ws";
import { track } from "ripple";

export function WsProbe({
  token,
  onUpdate,
}: {
  readonly token: WsService;
  readonly onUpdate?: WsHandler | undefined;
}) @{
  const { state } = useWs(token);
  const socketId = track<string | null>(null);
  const eventId = track<string | null>(null);
  const update = track("");

  useWsEvent(token, "connected", (event) => {
    const data = event.data as { readonly socketId: string };
    socketId.value = data.socketId;
    eventId.value = event.id;
  });
  useWsEvents(
    token,
    "product_update:{prodId}",
    onUpdate ??
      ((event) => {
        const data = event.data as { readonly name?: string };
        update.value = `${event.params?.prodId ?? ""}:${data.name ?? ""}`;
      }),
  );

  <div>
    <span class="ws-status">{state.value.status}</span>
    <span class="ws-socket">{socketId.value ?? ""}</span>
    <span class="ws-event">{eventId.value ?? ""}</span>
    <span class="ws-update">{update.value}</span>
  </div>
}

export function WsProbeIn({
  token,
  onUpdate,
  environment,
}: {
  readonly token: WsService;
  readonly onUpdate?: WsHandler | undefined;
  readonly environment: Environment;
}) @{
  RippleUiEnvironment.set(environment);
  <WsProbe token={token} onUpdate={onUpdate} />
}

import type { WsHandler, WsService } from "@efkit/ui-react/ws";
import { createChannelHook } from "@efkit/ui-react/channel";
import { useWs } from "@efkit/ui-react/ws";
import { useState } from "react";

export interface WsProbeProps {
  readonly token: WsService;
  readonly eventName?: string | undefined;
  readonly onUpdate?: WsHandler | undefined;
}

export function WsProbe({ token, eventName = "product_update:prod-42", onUpdate }: WsProbeProps) {
  const { state } = useWs(token);
  const useEvents = createChannelHook(token.channel);
  const [socketId, setSocketId] = useState<string | null>(null);
  const [eventId, setEventId] = useState<string | null>(null);
  const [update, setUpdate] = useState("");

  useEvents("connected", (event) => {
    const data = event.data as { readonly socketId: string };
    setSocketId(data.socketId);
    setEventId(event.id);
  });
  useEvents(
    eventName,
    onUpdate ??
      ((event) => {
        const data = event.data as { readonly name?: string };
        const id = event.name.split(":")[1] ?? "";
        setUpdate(`${id}:${data.name ?? ""}`);
      }),
  );

  return (
    <div>
      <span className="ws-status">{state.status}</span>
      <span className="ws-socket">{socketId ?? ""}</span>
      <span className="ws-event">{eventId ?? ""}</span>
      <span className="ws-update">{update}</span>
    </div>
  );
}

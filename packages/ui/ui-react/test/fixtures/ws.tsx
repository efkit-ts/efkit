import type { WsHandler, WsService } from "@efkit/ui-react/ws";
import { useWs, useWsEvent, useWsEvents } from "@efkit/ui-react/ws";
import { useState } from "react";

export interface WsProbeProps {
  readonly token: WsService;
  readonly onUpdate?: WsHandler | undefined;
}

export function WsProbe({ token, onUpdate }: WsProbeProps) {
  const { state } = useWs(token);
  const [socketId, setSocketId] = useState<string | null>(null);
  const [eventId, setEventId] = useState<string | null>(null);
  const [update, setUpdate] = useState("");

  useWsEvent(token, "connected", (event) => {
    const data = event.data as { readonly socketId: string };
    setSocketId(data.socketId);
    setEventId(event.id);
  });
  useWsEvents(
    token,
    "product_update:{prodId}",
    onUpdate ??
      ((event) => {
        const data = event.data as { readonly name?: string };
        setUpdate(`${event.params?.prodId ?? ""}:${data.name ?? ""}`);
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

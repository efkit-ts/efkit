import type { WsHandler } from "@efkit/ui-react/ws";
import { useWs, useWsEvent, useWsEvents } from "@efkit/ui-react/ws";
import { useState } from "react";

export interface WsProbeProps {
  readonly onUpdate?: WsHandler | undefined;
}

export function WsProbe({ onUpdate }: WsProbeProps) {
  const { state } = useWs();
  const [socketId, setSocketId] = useState<string | null>(null);
  const [eventId, setEventId] = useState<string | null>(null);
  const [update, setUpdate] = useState("");

  useWsEvent("connected", (event) => {
    const data = event.data as { readonly socketId: string };
    setSocketId(data.socketId);
    setEventId(event.id);
  });
  useWsEvents(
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

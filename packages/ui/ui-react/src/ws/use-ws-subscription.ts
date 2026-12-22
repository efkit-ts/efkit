import type { WsHandler, WsService } from "@efkit/ui/ws";
import { LevelEnvironment } from "@efkit/ui-platform-react/environment";
import { useContext, useEffect, useRef } from "react";
import { runEventHandler } from "../services/run-event-handler.js";
import { useService } from "../services/use-service.js";

/** Runs `handler` for events matching `pattern` while the component is mounted. */
export function useWsSubscription(token: WsService, pattern: string, handler: WsHandler): void {
  const service = useService(token);
  const environment = useContext(LevelEnvironment);
  const latest = useRef(handler);
  latest.current = handler;
  useEffect(() => {
    if (!service) {
      return;
    }
    const controller = new AbortController();
    const off = service.on(pattern, (event) => {
      runEventHandler(environment, () => latest.current(event), controller.signal);
    });
    service.connect();
    return () => {
      controller.abort();
      off();
    };
  }, [service, pattern, environment]);
}

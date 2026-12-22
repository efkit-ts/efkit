import type { SseHandler } from "@efkit/ui/sse";
import { LevelEnvironment } from "@efkit/ui-platform-react/environment";
import { SseService } from "@efkit/ui/sse";
import { useContext, useEffect, useRef } from "react";
import { runEventHandler } from "../services/run-event-handler.js";
import { useService } from "../services/use-service.js";

/** Subscribes to a server-sent event while the component is mounted. */
export function useSseEvent(name: string, handler: SseHandler): void {
  const service = useService(SseService);
  const environment = useContext(LevelEnvironment);
  const latest = useRef(handler);
  useEffect(() => {
    latest.current = handler;
  }, [handler]);
  useEffect(() => {
    if (!service) {
      return;
    }
    const controller = new AbortController();
    const off = service.on(name, (event) => {
      runEventHandler(environment, () => latest.current(event), controller.signal);
    });
    return () => {
      controller.abort();
      off();
    };
  }, [service, name, environment]);
}

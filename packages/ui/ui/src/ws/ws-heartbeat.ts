import { wsControl } from "./ws-control.js";
import { wsNetwork } from "./ws-network.js";

/** One live session's client-driven heartbeat timers. */
export interface WsHeartbeat {
  /** Any incoming frame proves the connection is alive and restarts the idle timer. */
  onFrame(): void;
  /** Pauses while the tab is hidden and probes immediately when it becomes visible again. */
  visibility(hidden: boolean): void;
  stop(): void;
}

/** Starts ping/pong timers: ping after an idle interval, then expect any frame within timeout. */
export function startWsHeartbeat(settings: {
  readonly interval: number;
  readonly timeout: number;
  readonly send: (frame: string) => void;
  readonly onTimeout: () => void;
}): WsHeartbeat {
  let pingTimer: ReturnType<typeof setTimeout> | undefined;
  let pongTimer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;

  const clear = (): void => {
    if (pingTimer !== undefined) {
      clearTimeout(pingTimer);
      pingTimer = undefined;
    }
    if (pongTimer !== undefined) {
      clearTimeout(pongTimer);
      pongTimer = undefined;
    }
  };

  const armPongTimeout = (): void => {
    if (stopped) {
      return;
    }
    pongTimer = setTimeout(() => {
      pongTimer = undefined;
      if (stopped) {
        return;
      }
      if (wsNetwork.isHidden()) {
        schedule();
        return;
      }
      settings.onTimeout();
    }, settings.timeout);
  };

  const pingNow = (): void => {
    if (stopped) {
      return;
    }
    clear();
    if (wsNetwork.isHidden()) {
      return;
    }
    settings.send(wsControl.ping());
    armPongTimeout();
  };

  function schedule(): void {
    if (stopped) {
      return;
    }
    clear();
    pingTimer = setTimeout(() => {
      pingTimer = undefined;
      if (stopped) {
        return;
      }
      if (wsNetwork.isHidden()) {
        schedule();
        return;
      }
      pingNow();
    }, settings.interval);
  }

  schedule();

  return {
    onFrame() {
      schedule();
    },
    visibility(hidden) {
      if (stopped) {
        return;
      }
      if (hidden) {
        clear();
        return;
      }
      pingNow();
    },
    stop() {
      stopped = true;
      clear();
    },
  };
}

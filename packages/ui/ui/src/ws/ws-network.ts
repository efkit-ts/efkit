export interface WsNetworkHandlers {
  onOnline(): void;
  onOffline(): void;
  onVisibility(visible: boolean): void;
  onPageHide(): void;
  onPageShow(): void;
}

/** Reads the browser's online, visibility and page lifecycle, when the globals exist. */
export const wsNetwork = {
  isOffline(): boolean {
    return typeof navigator !== "undefined" && navigator.onLine === false;
  },
  isHidden(): boolean {
    return typeof document !== "undefined" && document.hidden === true;
  },
  observe(handlers: WsNetworkHandlers): () => void {
    const win = typeof window === "undefined" ? undefined : window;
    const doc = typeof document === "undefined" ? undefined : document;
    const online = () => handlers.onOnline();
    const offline = () => handlers.onOffline();
    const visibility = () => handlers.onVisibility(!wsNetwork.isHidden());
    const pageHide = () => handlers.onPageHide();
    const pageShow = () => handlers.onPageShow();
    win?.addEventListener("online", online);
    win?.addEventListener("offline", offline);
    win?.addEventListener("pagehide", pageHide);
    win?.addEventListener("pageshow", pageShow);
    doc?.addEventListener("visibilitychange", visibility);
    return () => {
      win?.removeEventListener("online", online);
      win?.removeEventListener("offline", offline);
      win?.removeEventListener("pagehide", pageHide);
      win?.removeEventListener("pageshow", pageShow);
      doc?.removeEventListener("visibilitychange", visibility);
    };
  },
};

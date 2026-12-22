/** What shows the page again, as the mounted page's router does while the page is mounted. */
let refresh: (() => Promise<void>) | undefined;

/**
 * The page a call of `useDispatcher` or `useServerAction` answers to. An action that called
 * `refresh` has its answer held until the page is shown again, so what the action changed and
 * what the page shows agree when the call settles.
 */
export const pageRefresh = {
  /** Names what shows the page again; returns what forgets it. */
  track(show: () => Promise<void>): () => void {
    const previous = refresh;
    refresh = show;
    return () => {
      refresh = previous;
    };
  },
  /** Shows the page again, when a page is mounted. */
  show(): Promise<void> {
    return refresh?.() ?? Promise.resolve();
  },
};

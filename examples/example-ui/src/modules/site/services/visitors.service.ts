/** Counts visits since the server started: one instance serves every request. */
export class VisitorsService {
  #visits = 0;

  /** Counts one visit. */
  next(): number {
    return ++this.#visits;
  }
}

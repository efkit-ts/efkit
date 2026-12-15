/** Counts visits since the server started: one instance serves every request. */
export class VisitorsService {
  #visits = 0;

  next(): number {
    this.#visits += 1;
    return this.#visits;
  }
}

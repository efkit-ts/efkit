/** What `cancelRender` throws: a render that stops with no status and changes nothing. */
export class RenderCancelled extends Error {
  readonly _tag = "RenderCancelled";
  constructor() {
    super("The render was cancelled");
  }
}

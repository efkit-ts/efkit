/** Replaces `source.slice(start, end)` with `text`. */
export interface SourceEdit {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

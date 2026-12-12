/**
 * One declared response: a model with the metadata that says when a transport
 * selects it and how it writes it. `status` selects the response by its status
 * code; `contentType` is the media type it is written with, JSON when omitted.
 */
export interface DeclaredResponse {
  readonly model: unknown;
  readonly status?: number;
  readonly contentType?: string;
}

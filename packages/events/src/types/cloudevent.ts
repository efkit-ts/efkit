/**
 * The CloudEvents 1.0 envelope every boundary produces and consumes. Attribute
 * names are lowercase; `correlationid` and `causationid` are Efkit extensions
 * that carry the tracing model, and further lowercase extension attributes pass
 * through unchanged.
 *
 * @see https://github.com/cloudevents/spec/blob/v1.0.2/cloudevents/spec.md
 */
export interface CloudEvent<T = unknown> {
  readonly specversion: "1.0";
  readonly id: string;
  readonly source: string;
  readonly type: string;
  /** RFC 3339 timestamp. */
  readonly time: string;
  readonly datacontenttype?: string | undefined;
  readonly dataschema?: string | undefined;
  readonly subject?: string | undefined;
  /** The event payload; `undefined` when the event carries none. */
  readonly data: T;
  /** Efkit extension: the chain an event belongs to. The first event of a chain uses its own `id`. */
  readonly correlationid?: string | undefined;
  /** Efkit extension: the `id` of the event that caused this one. */
  readonly causationid?: string | undefined;
  /** Further extension attributes, all lowercase. */
  readonly [extension: string]: unknown;
}

# CloudEvents event shape plan

> For the agent shipping roadmap item 32. Kind: procedure.

Migrate the event envelope to CloudEvents 1.0. The roadmap item is
[32. CloudEvents event shape](../roadmap.md). The internal dispatch identity
stays unchanged; only the boundary envelope changes.

## Facts

- The current envelope lives in `packages/events/src/types/events.ts`:
  `EventMetadata` has `invocationId: string`, `correlationId?: string`,
  `causationId?: string`, `timestamp: number` (milliseconds), `source: string
  | undefined`, `eventName: string`, `module: ModuleClass | undefined`.
  `EventContext` carries `input`, `metadata`, `params?`, `payload?`.
  `EventDispatchOptions` has `source?`, `correlationId?`, `causationId?`,
  `module?`, `timeout?`.
- The field mapping is decided: `invocationId` → `id`, `eventName` → `type`,
  millisecond `timestamp` → RFC 3339 `time`, optional `source` → required
  `source`, `correlationId`/`causationId` → lowercase extension attributes
  `correlationid`/`causationid`, `input` → `data`. `params` and `module`
  stay internal.
- The envelope shape is decided: `specversion: "1.0"`, nonempty `id` and
  `type`, URI-reference `source`, RFC 3339 `time`, `data`, optional
  `datacontenttype`, `dataschema`, `subject`, plus the Efkit extensions.
- The dispatch engine is `EventBus` in
  `packages/events/src/services/event-bus.ts`; `@On` selection, lifecycles,
  error routing, and the compiled dispatch path must not change.
- The boundaries are the adapters in `packages/http` (binary mode,
  `ce-*` headers plus the raw `data` body), `packages/messaging`,
  `packages/messaging-ws`, and `packages/tasks` (structured mode, full
  envelope in the payload). Roadmap items 17 and 26-29 later consume
  CloudEvents-native triggers from Event Grid, Pub/Sub, Eventarc, and
  Knative; items 30 and 31 read the final attribute names.
- Effect `Schema` (in use) validates the envelope.

## Steps

1. **Declare the envelope.** Add the `CloudEvent<T>` interface and its
   `Schema` in `packages/events/src`, and map `EventMetadata` onto it in one
   place so every boundary shares the mapping.

2. **Build the codec.** One `CloudEventCodec` with `encode` and `decode` for
   both encodings: structured (full envelope in the payload) and binary
   (`ce-specversion`, `ce-id`, `ce-source`, `ce-type`, `ce-time` headers plus
   `content-type` and the raw body). Handle `data_base64` where the transport
   requires it.

3. **Wire the boundaries.** Each adapter decodes once at its boundary and
   dispatches the internal event with the original field names (`eventName`,
   `source`, `correlationId`, `input`); encoding applies on the way out.
   Reject malformed envelopes like any other decode failure; never silently
   drop attributes.

4. **Validate.** `specversion` exactly `"1.0"`, nonempty `id`/`type`,
   URI-reference `source`, RFC 3339 `time`, lowercase extension names,
   content-type-driven decoding.

5. **Test.** In `packages/events/test`, cover both encodings round-trip,
   malformed envelopes, extension round-trip, and boundary dispatch with the
   internal identity preserved. Rerun the events and transport suites;
   benchmark dispatch only if the shared path changed.

6. **Close.** Remove the roadmap item when it ships and delete this plan
   file.

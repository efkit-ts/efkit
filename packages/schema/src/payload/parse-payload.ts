import { Schema } from "effect";

/**
 * Pure payload parser: model in, decoder out. Transports and their middlewares
 * own validation policy (which stage, which failure); this never dispatches.
 */
export const parsePayload = Schema.decodeUnknownEffect;

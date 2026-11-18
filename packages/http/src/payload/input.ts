import { createToken } from "@effex/core/contracts";
import type { BodyParser } from "../contracts/abstracts/body-parser.js";

export const httpPayloadInput = createToken<{
  readonly path: Readonly<Record<string, string | undefined>>;
  readonly query: Readonly<Record<string, string | readonly string[] | undefined>>;
  readonly bodyParsers?: {
    readonly custom: ReadonlyMap<string, BodyParser>;
    readonly explicit?: BodyParser;
  };
}>("http:payload-input");

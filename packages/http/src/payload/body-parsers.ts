import { createToken } from "@effex/core/contracts";
import type { BodyParser } from "../contracts/abstracts/body-parser.js";

export const httpBodyParsers = createToken<{
  readonly custom: ReadonlyMap<string, BodyParser>;
  readonly explicit?: BodyParser;
}>("http:body-parsers");

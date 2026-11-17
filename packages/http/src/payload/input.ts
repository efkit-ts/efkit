import { createToken } from "@effex/core/contracts";

export const httpPayloadInput = createToken<{
  readonly path: Readonly<Record<string, string | undefined>>;
  readonly query: Readonly<Record<string, string | readonly string[] | undefined>>;
}>("http:payload-input");

import { Context } from "effect";
import { defaultConnection } from "../contracts/consts/default-connection.js";
import { connectionKey } from "./connection-key.js";

/** The Drizzle database registered under `name` by UseDrizzle; `Db` is asserted by the caller. */
export function drizzleDatabase<Db>(name: string = defaultConnection): Context.Key<never, Db> {
  return connectionKey("drizzle", name);
}

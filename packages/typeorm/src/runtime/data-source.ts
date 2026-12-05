import type { DataSource } from "typeorm";
import { Context } from "effect";
import { defaultConnection } from "../contracts/consts/default-connection.js";
import { connectionKey } from "./connection-key.js";

/** The `DataSource` registered under `name` by UseTypeOrm. */
export function dataSource(name: string = defaultConnection): Context.Key<never, DataSource> {
  return connectionKey("typeorm", name);
}

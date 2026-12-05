import type { Effect } from "effect";
import type { DatabaseOrm } from "../dtos/scaffold.dto.js";

export abstract class ConnectionCatalog {
  /** The names of the connections a project already declares for `orm`. */
  abstract list(orm: DatabaseOrm): Effect.Effect<readonly string[], Error>;
}

import type { DatabaseOrm } from "../dtos/scaffold.dto.js";

/** Every ORM the scaffolder can generate, in the order a prompt lists them. */
export const databaseOrms: readonly DatabaseOrm[] = ["mikro-orm", "typeorm", "drizzle"];

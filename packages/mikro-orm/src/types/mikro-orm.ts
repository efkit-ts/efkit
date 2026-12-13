import type { Options } from "@mikro-orm/core";

export type MikroOrmOptions = Partial<Options>;

/** `name` selects the connection; omitted, it is the default connection. */
export type MikroOrmStatics = { readonly name?: string } | undefined;

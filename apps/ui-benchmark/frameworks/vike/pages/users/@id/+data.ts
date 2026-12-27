import type { PageContextServer } from "vike/types";
import { findUser, site } from "../../../../shared/data";

export async function data(pageContext: PageContextServer) {
  return {
    site: site.name,
    section: "Users",
    user: findUser(pageContext.routeParams.id) ?? null,
  };
}

export type Data = Awaited<ReturnType<typeof data>>;

import type { PageContextServer } from "vike/types";
import { filteredUsers, site } from "../../../../shared/data";

export async function data(pageContext: PageContextServer) {
  const filter =
    new URL(pageContext.urlOriginal, "http://localhost").searchParams.get("filter") ?? "";
  return { site: site.name, section: "Users", filter, users: filteredUsers(filter) };
}

export type Data = Awaited<ReturnType<typeof data>>;

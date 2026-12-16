import { Module } from "@efkit/core";
import { UseHttp } from "@efkit/http";
import { ErrorPage, UseUi } from "@efkit/ui-platform";
import { files } from "virtual:efkit/assets";
import { NotFound } from "./modules/site/components/not-found.tsrx";
import { ServerError } from "./modules/site/components/server-error.tsrx";

/** The pages and layouts are found by their folders, matched by path; slots come with their host. */
@Module()
// The built browser files, served by the application itself; absent while Vite serves them.
@UseHttp({ handlers: [] }, { static: files })
@UseUi({
  path: "/",
  routes: "./modules/*/{pages,layouts}/*.ts",
})
@ErrorPage(NotFound, 404)
@ErrorPage(ServerError, "5xx")
export class AppModule {}

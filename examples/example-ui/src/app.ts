import { Module } from "@efkit/core";
import { UseHttp } from "@efkit/http";
import { ErrorPage, UseUi } from "@efkit/ui-platform";
import { NotFound } from "@shared/components/not-found.tsrx";
import { ServerError } from "@shared/components/server-error.tsrx";
import { files } from "virtual:efkit/assets";

/** The pages, layouts and slots are found by their folders; a page or layout lists the slots it renders by name. */
@Module()
// The built browser files, served by the application itself; absent while Vite serves them.
@UseHttp({ handlers: [] }, { static: files })
@UseUi({
  path: "/",
  routes: "@modules/*/{pages,layouts,slots}/*.ts",
})
@ErrorPage(NotFound, 404)
@ErrorPage(ServerError, "5xx")
export class AppModule {}

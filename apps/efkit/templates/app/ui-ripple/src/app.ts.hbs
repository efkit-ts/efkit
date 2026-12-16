import { Module } from "@efkit/core";
import { UseHttp } from "@efkit/http";
import { ErrorPage, UseUi } from "@efkit/ui-platform";
import { files } from "virtual:efkit/assets";
import { NotFound } from "@shared/components/not-found.tsrx";
import { ServerError } from "@shared/components/server-error.tsrx";

/** The pages and layouts are found by their folders, and matched by path. */
@Module()
// The built browser files, served by the application itself; absent while Vite serves them.
@UseHttp({ handlers: [] }, { static: files })
@UseUi({ routes: "@modules/*/{pages,layouts}/*.ts" })
@ErrorPage(NotFound, 404)
@ErrorPage(ServerError, "5xx")
export class AppModule {}

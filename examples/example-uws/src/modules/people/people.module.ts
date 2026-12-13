import { Module, UseLayer } from "@efkit/core";
import { RecordExports, RecordImports, UseHttp } from "@efkit/http";
import { ExportPeople } from "./presentation/handlers/export-people.handlers.js";
import { ImportPeople } from "./presentation/handlers/import-people.handlers.js";

@Module()
@UseLayer(RecordImports)
@UseLayer(RecordExports)
@UseHttp({ handlers: [ImportPeople, ExportPeople] })
export class PeopleModule {}

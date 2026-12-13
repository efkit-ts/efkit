import { PlatformSchemaSource } from "../../src/infrastructure/schemas/services/platform-schema-source.service.js";
import { platform } from "./platform.js";

export const schemaSource = (timeout?: number) => new PlatformSchemaSource(platform.fs, timeout);

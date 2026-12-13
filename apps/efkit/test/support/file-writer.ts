import { PlatformFileWriter } from "../../src/infrastructure/filesystem/services/platform-file-writer.service.js";
import { platform } from "./platform.js";

export const fileWriter = () => new PlatformFileWriter(platform.fs, platform.path);

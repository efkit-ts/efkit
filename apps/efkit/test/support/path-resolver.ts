import { PlatformPathResolver } from "../../src/infrastructure/filesystem/services/platform-path-resolver.service.js";
import { platform } from "./platform.js";

export const pathResolver = () => new PlatformPathResolver(platform.path);

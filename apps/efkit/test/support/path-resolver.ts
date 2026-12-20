import { PlatformPathResolver } from "../../src/infrastructure/filesystem/services/platform-path-resolver.service.js";
import { platformPath } from "./platform-path.js";

export const pathResolver = (cwd?: string) => new PlatformPathResolver(platformPath(cwd));

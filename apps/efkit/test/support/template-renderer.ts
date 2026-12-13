import { PlopRenderer } from "../../src/infrastructure/templates/services/plop-renderer.service.js";
import { platform } from "./platform.js";

export const templateRenderer = () => new PlopRenderer(platform.fs, platform.path);

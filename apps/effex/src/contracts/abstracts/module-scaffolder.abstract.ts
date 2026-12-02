import type { ScaffoldInput } from "../dtos/scaffold.dto.js";

export abstract class ModuleScaffolder {
  abstract addModule(input: ScaffoldInput): Promise<void>;
  abstract addFeature(input: ScaffoldInput): Promise<void>;
}

import type { TypeGenerationInput } from "../dtos/type-generation.dto.js";

export abstract class TypeGenerator {
  abstract generate(input: TypeGenerationInput): Promise<void>;
}

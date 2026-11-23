import type { ErasedRepository } from "./tokens.js";
import { Repository as Store } from "./tokens.js";

export class Service {
  constructor(readonly repository: Store) {}
}

export class InvalidService {
  constructor(readonly repository: ErasedRepository) {}
}

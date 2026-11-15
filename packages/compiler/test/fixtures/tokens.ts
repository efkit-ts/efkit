export abstract class Repository {
  abstract read(): string;
}

export interface ErasedRepository {
  read(): string;
}

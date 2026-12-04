export interface CreateInput {
  readonly name: string;
  readonly cli: boolean;
  readonly runtime: string;
  readonly packageManager: string;
  readonly efkitSource?: string | undefined;
  readonly install: boolean;
  readonly force: boolean;
}

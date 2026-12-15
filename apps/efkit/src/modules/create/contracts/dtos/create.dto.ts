export interface CreateInput {
  readonly name: string;
  readonly cli: boolean;
  /** The component runtime of a UI application; omitted, the application has no UI. */
  readonly ui?: string | undefined;
  readonly runtime: string;
  readonly packageManager: string;
  readonly efkitSource?: string | undefined;
  readonly install: boolean;
  readonly force: boolean;
}

export interface TypeGenerationInput {
  readonly type: string;
  readonly schema: string;
  readonly header?: string | undefined;
  readonly out?: string | undefined;
  readonly force: boolean;
}

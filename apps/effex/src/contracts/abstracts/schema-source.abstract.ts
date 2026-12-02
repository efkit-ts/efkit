export abstract class SchemaSource {
  abstract read(location: string, header?: string): Promise<string>;
}

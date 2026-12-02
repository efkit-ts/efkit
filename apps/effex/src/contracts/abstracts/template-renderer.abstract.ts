export abstract class TemplateRenderer {
  abstract render(template: string, data: Readonly<Record<string, unknown>>): Promise<string>;
  abstract fragment(path: string, data: Readonly<Record<string, unknown>>): Promise<string>;
  abstract files(
    folder: string,
    data: Readonly<Record<string, unknown>>,
  ): Promise<readonly { path: string; content: string }[]>;
}

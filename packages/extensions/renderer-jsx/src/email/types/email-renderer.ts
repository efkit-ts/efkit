export interface EmailRendererOptions {
  /**
   * A CSS file appended to the email stylesheet: `@theme` variables, `@utility` classes or
   * component rules. Prefer Tailwind utilities in `className`; reach for a file for what they
   * cannot express. It is read when the renderer is acquired.
   */
  readonly cssFile?: string | undefined;
}

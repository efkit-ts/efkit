export interface CsvExportOptions {
  /** Writes a header row from the struct's field names; the default is `true`. */
  readonly headers?: boolean;
  /** Encodes these struct fields, in this order; the default is every field in declaration order. */
  readonly columns?: readonly string[];
  readonly delimiter?: string;
}

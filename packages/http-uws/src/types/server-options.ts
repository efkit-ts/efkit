export interface ServerOptions {
  readonly port: number;
  /** Numeric IPv4 or IPv6 address. Defaults to 127.0.0.1. */
  readonly host?: string;
  readonly tls?: {
    readonly keyFile: string;
    readonly certFile: string;
  };
}

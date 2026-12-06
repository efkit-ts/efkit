/** What `@Procedure` declares for a handler: the procedure's name and its tRPC type. */
export interface TrpcMethod {
  readonly name: string;
  readonly type: "query" | "mutation";
}

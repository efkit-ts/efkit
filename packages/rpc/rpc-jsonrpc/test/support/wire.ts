/** Builders of JSON-RPC request texts, and of the responses the adapter answers them with. */
export const wire = {
  /** A request; `params` and `id` are left out when undefined. */
  call: (method: string, params?: unknown, id?: string | number | null) =>
    JSON.stringify({
      jsonrpc: "2.0",
      method,
      ...(params === undefined ? {} : { params }),
      ...(id === undefined ? {} : { id }),
    }),
  result: (value: unknown, id: string | number) => ({ jsonrpc: "2.0", result: value, id }),
  /** A failed call, as the serializer writes it: the fixed error and its copy in `data`. */
  failed: (code: number, message: string, id: string | number | null = null) => ({
    jsonrpc: "2.0",
    error: {
      _tag: "Cause",
      code,
      message,
      data: [{ _tag: "Fail", error: { code, message } }],
    },
    id,
  }),
  /** An item that is not a request. */
  invalidRequest: { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request" } },
  /** A body that is not JSON. */
  parseError: { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } },
};

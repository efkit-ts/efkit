export const RetryPolicy = Object.freeze({ Fail: false, Retry: true } as const);
export type RetryPolicy = (typeof RetryPolicy)[keyof typeof RetryPolicy];

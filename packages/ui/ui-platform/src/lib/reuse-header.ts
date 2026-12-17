/**
 * A browser that already runs the application sends what it holds with this header on a payload
 * request, as `writeHave`: the server does not run the `handle()` of a page it may reuse, and leaves
 * out data whose validator it already holds.
 */
export const reuseHeader = "x-efkit-have";

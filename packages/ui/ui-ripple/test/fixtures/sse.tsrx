import type { Environment } from "@efkit/ui-platform-ripple/hydration";
import type { SseHandler, SseService } from "@efkit/ui-ripple/sse";
import { RippleUiEnvironment } from "@efkit/ui-platform-ripple/hydration";
import { useSse, useSseEvent } from "@efkit/ui-ripple/sse";

export function SseProbe({
  token,
  environment,
  handler,
}: {
  readonly token: SseService;
  readonly environment: Environment;
  readonly handler: SseHandler;
}) @{
  RippleUiEnvironment.set(environment);
  const { status, connect } = useSse(token);
  useSseEvent(token, "message", handler);
  <button onclick={connect}>{status.value}</button>
}

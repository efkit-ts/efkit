import type { Environment } from "@efkit/ui-platform-ripple/hydration";
import type { SseHandler } from "@efkit/ui-ripple/sse";
import { RippleUiEnvironment } from "@efkit/ui-platform-ripple/hydration";
import { useSse, useSseEvent } from "@efkit/ui-ripple/sse";

export function SseProbe({
  environment,
  handler,
}: {
  readonly environment: Environment;
  readonly handler: SseHandler;
}) @{
  RippleUiEnvironment.set(environment);
  const { status, connect } = useSse();
  useSseEvent("message", handler);
  <button onclick={connect}>{status.value}</button>
}

export function subscriptionRequest(query: string, signal?: AbortSignal): RequestInit {
  return {
    method: "POST",
    headers: { "content-type": "application/json", accept: "text/event-stream" },
    body: JSON.stringify({ query }),
    ...(signal ? { signal } : {}),
  };
}

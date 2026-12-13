export function redisOptions() {
  const socket = process.env.EFKIT_CACHE_REDIS_SOCKET;
  if (socket) {
    return { socket: { path: socket, tls: false as const } };
  }
  const url = process.env.EFKIT_TEST_REDIS_URL;
  if (url) {
    return { url };
  }
  throw new Error("Set EFKIT_CACHE_REDIS_SOCKET or EFKIT_TEST_REDIS_URL");
}

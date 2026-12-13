export function bucketKey(namespace: string, key: string): string {
  return JSON.stringify([namespace, key]);
}

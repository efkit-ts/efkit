/** `input` as its `handle()` reads it; `onRead` runs whenever the load reads one of `names`, even through a spread. */
export function trackReads<Input extends object>(
  input: Input,
  names: readonly PropertyKey[],
  onRead: () => void,
): Input {
  return new Proxy(input, {
    get(target, key, receiver) {
      if (names.includes(key)) {
        onRead();
      }
      return Reflect.get(target, key, receiver);
    },
  });
}

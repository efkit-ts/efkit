/** `input` as its `handle()` reads it; `onRead` runs whenever the load reads one of `names`, even through a spread. */
export function trackReads<Input extends object>(
  input: Input,
  names: readonly PropertyKey[],
  onRead: () => void,
): Input {
  for (const key of names) {
    const value = Reflect.get(input, key);
    Object.defineProperty(input, key, {
      configurable: true,
      enumerable: true,
      get() {
        onRead();
        return value;
      },
    });
  }
  return input;
}

/** `virtual:efkit/actions` in a test: the action modules the plugin would gather. */
export const serverFunctions = import.meta.glob("../../src/**/*.{action,actions}.ts", {
  eager: true,
});

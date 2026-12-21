import type { PasswordEstimate, PasswordStrengthEstimator } from "../types/password-strength.js";

let loading: Promise<PasswordStrengthEstimator> | undefined;

/** Loads and initializes zxcvbn with its dictionaries on first use; callers share one promise. */
export function loadPasswordStrengthEstimator(): Promise<PasswordStrengthEstimator> {
  loading ??= Promise.all([
    import("@zxcvbn-ts/core"),
    import("@zxcvbn-ts/language-common"),
    import("@zxcvbn-ts/language-en"),
  ])
    .then(([core, common, en]) => {
      const zxcvbn = new core.ZxcvbnFactory({
        translations: en.translations,
        graphs: common.adjacencyGraphs,
        dictionary: {
          ...common.dictionary,
          ...en.dictionary,
        },
      });
      return {
        estimate: (password: string): PasswordEstimate => {
          const result = zxcvbn.check(password);
          return {
            score: result.score,
            warning: result.feedback.warning || undefined,
            suggestions: [...result.feedback.suggestions],
          };
        },
      };
    })
    .catch((error: unknown) => {
      loading = undefined;
      throw error;
    });
  return loading;
}

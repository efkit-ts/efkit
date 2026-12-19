/** The language a source file is parsed as: a `.tsx` file holds JSX, a `.ts` file does not. */
export const sourceLang = (id: string): "ts" | "tsx" => (/\.[cm]?tsx$/.test(id) ? "tsx" : "ts");

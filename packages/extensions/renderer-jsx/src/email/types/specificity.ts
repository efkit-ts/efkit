/** How specific a selector is: its ids, then its classes and attributes, then its tags. */
export type Specificity = readonly [ids: number, classes: number, tags: number];

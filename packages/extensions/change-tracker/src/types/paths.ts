/** Values a tracked entity keeps as they are: copied, never entered. */
type Atom = null | undefined | string | number | boolean | bigint | symbol | Date | Function;

/** Escapes `~` as `~0`, then `/` as `~1`: the JSON Pointer form of a property name. */
type Escape<S extends string> = EscapeSlash<EscapeTilde<S>>;

type EscapeTilde<S extends string> = S extends `${infer head}~${infer rest}`
  ? `${head}~0${EscapeTilde<rest>}`
  : S;

type EscapeSlash<S extends string> = S extends `${infer head}/${infer rest}`
  ? `${head}~1${EscapeSlash<rest>}`
  : S;

/** Reads a JSON Pointer reference token back as a property name. */
type Unescape<S extends string> = S extends `${infer head}~1${infer rest}`
  ? `${head}/${Unescape<rest>}`
  : S extends `${infer head}~0${infer rest}`
    ? `${head}~${Unescape<rest>}`
    : S;

type Keys<T> = T extends readonly unknown[] ? never : keyof T & string;

type Pointers<T, Prefix extends string, Depth extends readonly unknown[]> = [
  Depth["length"],
] extends [6]
  ? never
  : T extends readonly unknown[]
    ?
        | `${Prefix}/${number}`
        | `${Prefix}/-`
        | Pointers<T[number], `${Prefix}/${number}`, [...Depth, unknown]>
    : T extends Atom
      ? never
      : object extends T
        ? never
        : {
            [K in Keys<T>]: T[K] extends Function
              ? never
              :
                  | `${Prefix}/${Escape<K>}`
                  | Pointers<T[K], `${Prefix}/${Escape<K>}`, [...Depth, unknown]>;
          }[Keys<T>];

/**
 * A JSON Pointer to a property of `T`, six levels deep at most:
 * `/email`, `/profile/city`, `/tags/0`, or `/tags/-` to append to an array.
 */
export type JsonPointer<T> = Pointers<T, "", []>;

type Child<T, K> = T extends readonly (infer Element)[]
  ? K extends `${number}` | "-"
    ? Element
    : never
  : K extends keyof T
    ? T[K]
    : never;

/** The value of `T` at one of its pointers: `PointerValue<User, "/profile/city">` is `string`. */
export type PointerValue<T, P extends string> = P extends `/${infer head}/${infer rest}`
  ? PointerValue<Child<T, Unescape<head>>, `/${rest}`>
  : P extends `/${infer head}`
    ? Child<T, Unescape<head>>
    : never;

/** `T` with every property optional, down to its records; an array, a `Date` or a function replaces the value. */
export type DeepPartial<T> = T extends readonly unknown[] | Date | Function
  ? T
  : T extends object
    ? { [K in keyof T]?: DeepPartial<T[K]> }
    : T;

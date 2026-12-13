export type Awaitable<T> = T | PromiseLike<T>;
export type Class<T = unknown> = abstract new (...arguments_: never[]) => T;
export type ServiceClass<T = unknown> = new (...arguments_: never[]) => T;

declare const tokenType: unique symbol;
export type TypedToken<T> = symbol & { readonly [tokenType]?: T };
export type DecoratorTarget = object | symbol;
export type AnnotationDecorator = (target: DecoratorTarget, property?: unknown) => void;
export type ComposableDecorator = (target: never, context: never) => unknown;
export type ComposedDecorator = <Target extends DecoratorTarget>(
  target: Target,
  property?: unknown,
) => Target | void;

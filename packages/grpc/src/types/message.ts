export type GrpcScalar =
  | "bool"
  | "bytes"
  | "double"
  | "fixed32"
  | "float"
  | "int32"
  | "sfixed32"
  | "sint32"
  | "string"
  | "uint32";

export interface GrpcField {
  readonly number: number;
  readonly type: GrpcScalar;
  readonly repeated?: true;
}

export interface GrpcMessage<
  Fields extends Readonly<Record<string, GrpcField>> = Readonly<Record<string, GrpcField>>,
> {
  readonly name: string;
  readonly doc?: string;
  readonly fields: Fields;
}

type ScalarValue<T extends GrpcScalar> = T extends "string"
  ? string
  : T extends "bool"
    ? boolean
    : T extends "bytes"
      ? Uint8Array
      : number;

export type GrpcMessageData<M extends GrpcMessage> = {
  [K in keyof M["fields"]]: M["fields"][K]["repeated"] extends true
    ? readonly ScalarValue<M["fields"][K]["type"]>[]
    : ScalarValue<M["fields"][K]["type"]>;
};

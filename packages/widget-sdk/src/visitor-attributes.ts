/** Application-defined data shown under Integration data in Convor. */
export type ConvorAttributeScalar = string | number | boolean;

export interface ConvorLabeledAttribute {
  type?: never;
  label: string;
  value: ConvorAttributeScalar;
}

export type ConvorTypedAttribute = { label?: string } & (
  | { type: "string" | "date" | "datetime" | "time"; value: string }
  | { type: "number"; value: number }
  | { type: "boolean"; value: boolean }
  | { type: "monetary"; value: number; currency: string }
);

export type ConvorAttributeValue =
  | ConvorAttributeScalar
  | ConvorLabeledAttribute
  | ConvorTypedAttribute
  | null;

export type ConvorAttributes = Record<string, ConvorAttributeValue>;

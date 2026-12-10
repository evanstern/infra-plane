/** A page of a listing: the items and the cursor of the next page, or null at the end. */
export type Page<T> = { items: T[]; nextCursor: string | null };

/** The inferred type with every property and array made read-only, deeply. */
export type DeepReadonly<T> = T extends (infer U)[]
  ? readonly DeepReadonly<U>[]
  : T extends object
    ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
    : T;

/** The structural part of a zod schema the clients need: parse without throwing. */
export type SchemaOf<T> = {
  safeParse(value: unknown): { success: true; data: T } | { success: false };
};

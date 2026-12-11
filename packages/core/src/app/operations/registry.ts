import type { AnyOperation, Operation } from "./types.js";

/** Identity helper that infers an operation's input and output types from its schema and run. */
export const defineOperation = <I, O = Record<string, unknown>>(
  op: Operation<I, O>,
): Operation<I, O> => op;

export interface OperationRegistry {
  /** Every operation, in registration order. */
  readonly list: readonly AnyOperation[];
  get(id: string): AnyOperation | undefined;
}

/** Builds a registry; throws when two operations share an id. */
export const createRegistry = (ops: readonly AnyOperation[]): OperationRegistry => {
  const byId = new Map<string, AnyOperation>();
  for (const op of ops) {
    if (byId.has(op.id)) throw new Error(`duplicate operation id: ${op.id}`);
    byId.set(op.id, op);
  }
  const list = [...ops];
  return { list, get: (id) => byId.get(id) };
};

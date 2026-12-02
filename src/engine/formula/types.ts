export type FieldValue = number | string

export type Context = {
  /** Current record's field values. */
  fields: Record<string, FieldValue>
  /** All records in the collection. */
  records: Record<string, FieldValue>[]
  now: Date
  /**
   * Optional map of formula-typed field name -> expr for the collection.
   * `sum(name)` evaluates these per record instead of reading the raw value (DS-FML-005).
   */
  formulaFields?: Record<string, string>
}

export class FormulaError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'FormulaError'
  }
}

export type ASTNode =
  | { kind: 'num'; value: number }
  | { kind: 'str'; value: string }
  | { kind: 'field'; name: string }
  | { kind: 'binop'; op: string; left: ASTNode; right: ASTNode }
  | { kind: 'unary'; op: '-'; operand: ASTNode }
  | { kind: 'if'; cond: ASTNode; then: ASTNode; else_: ASTNode }
  | { kind: 'sum'; field: string }
  | { kind: 'count' }
  | { kind: 'days'; a: ASTNode; b: ASTNode }

export type TokenType =
  | 'NUM'
  | 'STR'
  | 'IDENT'
  | 'OP'
  | 'LPAREN'
  | 'RPAREN'
  | 'COMMA'
  | 'EOF'

export type Token = { type: TokenType; value: string }

export type Steps = { count: number }

export const MAX_EXPR_LENGTH = 500
export const MAX_DEPTH = 20
export const MAX_STEPS = 1000

import { evaluate } from './evaluator'
import { parse } from './parser'
import { tokenise } from './tokeniser'
import type { ASTNode, Context } from './types'

export { FormulaError } from './types'
export type { ASTNode, Context } from './types'

/** tokenise → parse; throws FormulaError on any error. */
export function parseFormula(expr: string): ASTNode {
  return parse(tokenise(expr))
}

/** tokenise → parse → evaluate with a fresh step counter; throws FormulaError. */
export function evalFormula(expr: string, ctx: Context): number | string {
  return evaluate(parseFormula(expr), ctx, { count: 0 })
}

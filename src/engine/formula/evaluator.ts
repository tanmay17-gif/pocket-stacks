import { parse } from './parser'
import { tokenise } from './tokeniser'
import { FormulaError, MAX_STEPS, type ASTNode, type Context, type Steps } from './types'

type Value = number | string

function num(v: Value, what: string): number {
  if (typeof v !== 'number') throw new FormulaError(`type mismatch: ${what} must be a number`)
  return v
}

function parseDate(v: Value): number {
  if (typeof v !== 'string') throw new FormulaError('days expects date strings')
  const t = Date.parse(v)
  if (Number.isNaN(t)) throw new FormulaError(`invalid date '${v}'`)
  return t
}

export function evaluate(node: ASTNode, ctx: Context, steps: Steps): Value {
  steps.count++
  if (steps.count > MAX_STEPS) throw new FormulaError('evaluation step limit exceeded')

  switch (node.kind) {
    case 'num':
    case 'str':
      return node.value
    case 'field': {
      if (!Object.prototype.hasOwnProperty.call(ctx.fields, node.name)) {
        throw new FormulaError(`unknown field '${node.name}'`)
      }
      return ctx.fields[node.name]
    }
    case 'unary':
      return -num(evaluate(node.operand, ctx, steps), 'operand')
    case 'if': {
      const cond = num(evaluate(node.cond, ctx, steps), 'condition')
      return evaluate(cond !== 0 ? node.then : node.else_, ctx, steps)
    }
    case 'count':
      return ctx.records.length
    case 'days': {
      const a = parseDate(evaluate(node.a, ctx, steps))
      const b = parseDate(evaluate(node.b, ctx, steps))
      return Math.round((b - a) / 86_400_000)
    }
    case 'sum':
      return evalSum(node.field, ctx, steps)
    case 'binop':
      return evalBinop(node, ctx, steps)
  }
}

function evalSum(field: string, ctx: Context, steps: Steps): number {
  const exprSrc =
    ctx.formulaFields && Object.prototype.hasOwnProperty.call(ctx.formulaFields, field)
      ? ctx.formulaFields[field]
      : undefined
  const ast = exprSrc === undefined ? undefined : parse(tokenise(exprSrc))
  let total = 0
  for (const r of ctx.records) {
    let v: Value
    if (ast) {
      const child: Context = { fields: r, records: ctx.records, now: ctx.now, formulaFields: ctx.formulaFields }
      v = evaluate(ast, child, steps)
    } else {
      if (!Object.prototype.hasOwnProperty.call(r, field)) {
        throw new FormulaError(`unknown field '${field}'`)
      }
      v = r[field]
    }
    total += num(v, `sum(${field}) value`)
  }
  return total
}

function evalBinop(
  node: Extract<ASTNode, { kind: 'binop' }>,
  ctx: Context,
  steps: Steps,
): Value {
  const l = evaluate(node.left, ctx, steps)
  const r = evaluate(node.right, ctx, steps)
  switch (node.op) {
    case '+':
      return num(l, 'left operand') + num(r, 'right operand')
    case '-':
      return num(l, 'left operand') - num(r, 'right operand')
    case '*':
      return num(l, 'left operand') * num(r, 'right operand')
    case '/': {
      const d = num(r, 'right operand')
      if (d === 0) throw new FormulaError('division by zero')
      return num(l, 'left operand') / d
    }
    case 'and':
      return num(l, 'left operand') !== 0 && num(r, 'right operand') !== 0 ? 1 : 0
    case 'or':
      return num(l, 'left operand') !== 0 || num(r, 'right operand') !== 0 ? 1 : 0
    case '=':
    case '!=':
    case '<':
    case '>':
    case '<=':
    case '>=': {
      if (typeof l !== typeof r) throw new FormulaError('type mismatch in comparison')
      let res: boolean
      switch (node.op) {
        case '=': res = l === r; break
        case '!=': res = l !== r; break
        case '<': res = l < r; break
        case '>': res = l > r; break
        case '<=': res = l <= r; break
        default: res = l >= r
      }
      return res ? 1 : 0
    }
    default:
      throw new FormulaError(`unknown operator '${node.op}'`)
  }
}

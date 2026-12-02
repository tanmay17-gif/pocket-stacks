import { FormulaError, MAX_DEPTH, type ASTNode, type Token, type TokenType } from './types'

const COMPARE_OPS = new Set(['=', '!=', '<', '>', '<=', '>='])

/**
 * Recursive descent parser (DS-FML-004). A bare identifier not followed by '('
 * is a field reference; an identifier followed by '(' must be if/sum/count/days.
 */
export function parse(tokens: Token[]): ASTNode {
  let pos = 0
  let depth = 0

  const peek = (): Token => tokens[pos] ?? { type: 'EOF', value: '' }
  const next = (): Token => {
    const t = peek()
    if (t.type !== 'EOF') pos++
    return t
  }
  const expect = (type: TokenType): Token => {
    const t = peek()
    if (t.type !== type) throw new FormulaError(`expected ${type} but found ${t.type}`)
    return next()
  }
  const isKeyword = (t: Token, kw: string) => t.type === 'IDENT' && t.value === kw

  const enter = () => {
    depth++
    if (depth > MAX_DEPTH) throw new FormulaError('expression too deep')
  }
  const leave = () => {
    depth--
  }

  function parseExpr(): ASTNode {
    enter()
    const node = parseOr()
    leave()
    return node
  }

  function parseOr(): ASTNode {
    let left = parseAnd()
    while (isKeyword(peek(), 'or')) {
      next()
      left = { kind: 'binop', op: 'or', left, right: parseAnd() }
    }
    return left
  }

  function parseAnd(): ASTNode {
    let left = parseCompare()
    while (isKeyword(peek(), 'and')) {
      next()
      left = { kind: 'binop', op: 'and', left, right: parseCompare() }
    }
    return left
  }

  function parseCompare(): ASTNode {
    const left = parseAdd()
    const t = peek()
    if (t.type === 'OP' && COMPARE_OPS.has(t.value)) {
      next()
      return { kind: 'binop', op: t.value, left, right: parseAdd() }
    }
    return left
  }

  function parseAdd(): ASTNode {
    let left = parseMul()
    for (;;) {
      const t = peek()
      if (t.type === 'OP' && (t.value === '+' || t.value === '-')) {
        next()
        left = { kind: 'binop', op: t.value, left, right: parseMul() }
      } else return left
    }
  }

  function parseMul(): ASTNode {
    let left = parseUnary()
    for (;;) {
      const t = peek()
      if (t.type === 'OP' && (t.value === '*' || t.value === '/')) {
        next()
        left = { kind: 'binop', op: t.value, left, right: parseUnary() }
      } else return left
    }
  }

  function parseUnary(): ASTNode {
    const t = peek()
    if (t.type === 'OP' && t.value === '-') {
      next()
      enter()
      const operand = parseUnary()
      leave()
      return { kind: 'unary', op: '-', operand }
    }
    return parsePrimary()
  }

  function parsePrimary(): ASTNode {
    const t = next()
    switch (t.type) {
      case 'NUM':
        return { kind: 'num', value: Number(t.value) }
      case 'STR':
        return { kind: 'str', value: t.value }
      case 'LPAREN': {
        const inner = parseExpr()
        expect('RPAREN')
        return inner
      }
      case 'IDENT':
        return parseIdent(t.value)
      case 'EOF':
        throw new FormulaError('unexpected end of expression')
      default:
        throw new FormulaError(`unexpected token '${t.value}'`)
    }
  }

  function parseIdent(name: string): ASTNode {
    if (name === 'and' || name === 'or') {
      throw new FormulaError(`unexpected keyword '${name}'`)
    }
    if (peek().type !== 'LPAREN') return { kind: 'field', name }
    next()
    switch (name) {
      case 'if': {
        const cond = parseExpr()
        expect('COMMA')
        const then = parseExpr()
        expect('COMMA')
        const else_ = parseExpr()
        expect('RPAREN')
        return { kind: 'if', cond, then, else_ }
      }
      case 'sum': {
        const t = next()
        if (t.type !== 'IDENT' && t.type !== 'STR') throw new FormulaError('sum expects a field name')
        expect('RPAREN')
        return { kind: 'sum', field: t.value }
      }
      case 'count':
        expect('RPAREN')
        return { kind: 'count' }
      case 'days': {
        const a = parseExpr()
        expect('COMMA')
        const b = parseExpr()
        expect('RPAREN')
        return { kind: 'days', a, b }
      }
      default:
        throw new FormulaError(`unknown function '${name}'`)
    }
  }

  const root = parseExpr()
  expect('EOF')
  return root
}

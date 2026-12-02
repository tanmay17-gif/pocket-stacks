import { FormulaError, MAX_EXPR_LENGTH, type Token } from './types'

const isDigit = (c: string) => c >= '0' && c <= '9'
const isIdentStart = (c: string) => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || c === '_'
const isIdentPart = (c: string) => isIdentStart(c) || isDigit(c)

export function tokenise(expr: string): Token[] {
  if (expr.length > MAX_EXPR_LENGTH) {
    throw new FormulaError('expression too long')
  }
  const tokens: Token[] = []
  let i = 0
  while (i < expr.length) {
    const c = expr[i]
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') {
      i++
    } else if (isDigit(c)) {
      let j = i
      while (j < expr.length && isDigit(expr[j])) j++
      if (expr[j] === '.') {
        j++
        if (!(j < expr.length && isDigit(expr[j]))) throw new FormulaError('malformed number')
        while (j < expr.length && isDigit(expr[j])) j++
      }
      tokens.push({ type: 'NUM', value: expr.slice(i, j) })
      i = j
    } else if (c === "'") {
      const end = expr.indexOf("'", i + 1)
      if (end === -1) throw new FormulaError('unterminated string')
      tokens.push({ type: 'STR', value: expr.slice(i + 1, end) })
      i = end + 1
    } else if (isIdentStart(c)) {
      let j = i + 1
      while (j < expr.length && isIdentPart(expr[j])) j++
      tokens.push({ type: 'IDENT', value: expr.slice(i, j) })
      i = j
    } else if (c === '<' || c === '>') {
      if (expr[i + 1] === '=') {
        tokens.push({ type: 'OP', value: c + '=' })
        i += 2
      } else {
        tokens.push({ type: 'OP', value: c })
        i++
      }
    } else if (c === '!') {
      if (expr[i + 1] !== '=') throw new FormulaError("unexpected character '!'")
      tokens.push({ type: 'OP', value: '!=' })
      i += 2
    } else if (c === '+' || c === '-' || c === '*' || c === '/' || c === '=') {
      tokens.push({ type: 'OP', value: c })
      i++
    } else if (c === '(') {
      tokens.push({ type: 'LPAREN', value: c })
      i++
    } else if (c === ')') {
      tokens.push({ type: 'RPAREN', value: c })
      i++
    } else if (c === ',') {
      tokens.push({ type: 'COMMA', value: c })
      i++
    } else {
      throw new FormulaError(`unexpected character '${c}'`)
    }
  }
  tokens.push({ type: 'EOF', value: '' })
  return tokens
}

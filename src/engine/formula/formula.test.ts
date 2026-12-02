import { describe, expect, it } from 'vitest'
import { evalFormula, FormulaError, parseFormula, type Context } from './index'

const ctx: Context = { fields: {}, records: [], now: new Date('2025-01-01') }

describe('formula', () => {
  it('evaluates precedence', () => expect(evalFormula('2 + 3 * 4', ctx)).toBe(14))
  it('evaluates if', () => expect(evalFormula("if(1, 'yes', 'no')", ctx)).toBe('yes'))
  it('comparison and logic', () => {
    expect(evalFormula('1 < 2 and 3 >= 3', ctx)).toBe(1)
    expect(evalFormula("'a' = 'b' or 0", ctx)).toBe(0)
    expect(evalFormula('-2 * -3', ctx)).toBe(6)
  })
  it('days and count', () => {
    expect(evalFormula("days('2025-01-01', '2025-01-11')", ctx)).toBe(10)
    expect(evalFormula('count()', { ...ctx, records: [{}, {}] })).toBe(2)
  })
  it('rejects bad input', () => {
    expect(() => evalFormula('', ctx)).toThrow(FormulaError)
    expect(() => evalFormula('evil()', ctx)).toThrow(FormulaError)
    expect(() => evalFormula('1 / 0', ctx)).toThrow(FormulaError)
    expect(() => evalFormula("1 + 'a'", ctx)).toThrow(FormulaError)
    expect(() => evalFormula('1 + 1'.padEnd(501, ' '), ctx)).toThrow(FormulaError)
    expect(() => parseFormula('((1 + 2')).toThrow(FormulaError)
    expect(() => parseFormula('1 # 2')).toThrow(FormulaError)
  })
  it('limits depth', () => {
    expect(() => parseFormula('('.repeat(25) + '1' + ')'.repeat(25))).toThrow('expression too deep')
  })
  it('limits steps', () => {
    const c: Context = {
      ...ctx,
      records: Array.from({ length: 600 }, () => ({ a: 1 })),
      formulaFields: { b: 'a + 1' },
    }
    expect(() => evalFormula('sum(b)', c)).toThrow('step limit')
  })
  it('sum evaluates formula fields per record', () => {
    const c: Context = {
      ...ctx,
      records: [
        { price: 100, advance: 30, balance: 999 },
        { price: 50, advance: 10, balance: 999 },
      ],
      formulaFields: { balance: 'price - advance' },
    }
    expect(evalFormula('sum(balance)', c)).toBe(110)
    expect(evalFormula('sum(price)', c)).toBe(150)
  })
})

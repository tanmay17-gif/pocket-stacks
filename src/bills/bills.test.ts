import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { computeBalanceDue, computeGrossTotal, computeLineTotal, computeNetTotal } from './arithmetic'
import type { LineItem } from './types'

const lineItemInput = fc.record({
  quantity: fc.integer({ min: 1, max: 1000 }),
  unitPrice: fc.integer({ min: 0, max: 10_000_000 }),
})

describe('bill arithmetic properties', () => {
  // Feature: bills, Property 1: Net total equals sum of line items minus discount plus tax
  // **Validates: Requirements 1.6, 1.7, 1.8, 1.10, 9.1, 9.3, 9.4**
  it('Property 1: Net total equals sum of line items minus discount plus tax', () => {
    fc.assert(
      fc.property(
        fc.array(lineItemInput, { minLength: 1, maxLength: 20 }),
        fc.integer({ min: 0, max: 100_000_000 }),
        fc.integer({ min: 0, max: 100_000_000 }),
        (inputs, discount, tax) => {
          const lineItems: LineItem[] = inputs.map((i) => ({
            description: 'item',
            quantity: i.quantity,
            unitPrice: i.unitPrice,
            lineTotal: computeLineTotal(i.quantity, i.unitPrice),
          }))
          const gross = computeGrossTotal(lineItems)
          const net = computeNetTotal(gross, discount, tax)
          expect(gross).toBe(inputs.reduce((s, i) => s + i.quantity * i.unitPrice, 0))
          expect(net).toBe(Math.max(0, gross - discount + tax))
          expect(Number.isInteger(net)).toBe(true)
        },
      ),
      { numRuns: 100 },
    )
  })

  // Feature: bills, Property 2: Balance due equals net total minus paid
  // **Validates: Requirements 1.9, 9.2, 9.3, 9.4**
  it('Property 2: Balance due equals net total minus paid', () => {
    fc.assert(
      fc.property(fc.integer(), fc.integer(), (netTotal, paid) => {
        const balance = computeBalanceDue(netTotal, paid)
        return balance === netTotal - paid && Number.isInteger(balance)
      }),
      { numRuns: 100 },
    )
  })
})

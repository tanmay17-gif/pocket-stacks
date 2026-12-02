// Groups products under category headings (REQ-4.2), in first-seen order.
import type { Product } from '../../schema/stack'

export interface CategoryGroup {
  category: string
  products: Product[]
}

export function groupByCategory(products: Product[]): CategoryGroup[] {
  const groups = new Map<string, Product[]>()
  for (const p of products) {
    const list = groups.get(p.category)
    if (list) list.push(p)
    else groups.set(p.category, [p])
  }
  return [...groups].map(([category, items]) => ({ category, products: items }))
}

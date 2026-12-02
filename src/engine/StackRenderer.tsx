import { useState } from 'react'
import type { Stack } from '../schema/stack'
import { CardRenderer, type Row } from './CardRenderer'
import { useNavigation } from './useNavigation'

const WIPE_MS = 200

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

export function StackRenderer({ stack }: { stack: Stack }) {
  const navigation = useNavigation(stack.cards[0].id)
  const [records, setRecords] = useState<Row[]>([])
  const card =
    stack.cards.find((c) => c.id === navigation.currentCardId) ?? stack.cards[0]

  return (
    <div
      key={card.id}
      className="card-wipe"
      style={{ animationDuration: prefersReducedMotion() ? '0ms' : `${WIPE_MS}ms` }}
    >
      <CardRenderer
        card={card}
        stack={stack}
        navigation={navigation}
        records={records}
        setRecords={setRecords}
      />
    </div>
  )
}

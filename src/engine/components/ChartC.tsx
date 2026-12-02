import type { Component } from '../../schema/stack'
import type { ComponentProps } from '../CardRenderer'
import { useRows } from '../runtime'

export function ChartC({
  component,
  records,
}: ComponentProps<Extract<Component, { type: 'chart' }>>) {
  const W = 300
  const H = 150
  const rows = useRows(component.from, records)
  const ys = rows.map((r) => {
    const n = Number(r[component.y])
    return Number.isFinite(n) ? n : 0
  })
  const max = Math.max(1, ...ys)
  const n = ys.length
  const step = n > 0 ? W / n : W
  const py = (v: number) => H - (v / max) * (H - 4) - 2
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${component.y} by ${component.x}`} style={{ width: '100%', border: '2px solid #000', background: '#fff' }}>
      {component.kind === 'bar'
        ? ys.map((v, i) => (
            <rect key={i} x={i * step + step * 0.1} y={py(v)} width={step * 0.8} height={H - py(v)} fill="#000" />
          ))
        : n > 0 && (
            <polyline
              fill="none"
              stroke="#000"
              strokeWidth={2}
              points={ys.map((v, i) => `${i * step + step / 2},${py(v)}`).join(' ')}
            />
          )}
    </svg>
  )
}

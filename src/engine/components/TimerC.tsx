import { useEffect, useState } from 'react'
import type { Component } from '../../schema/stack'
import type { ComponentProps } from '../CardRenderer'

function fmt(s: number): string {
  const m = Math.floor(s / 60)
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

export function TimerC({ component }: ComponentProps<Extract<Component, { type: 'timer' }>>) {
  const [seconds, setSeconds] = useState(0)
  const [running, setRunning] = useState(false)

  useEffect(() => {
    if (!running) return
    const id = setInterval(() => setSeconds((s) => s + 1), 1000)
    return () => clearInterval(id)
  }, [running])

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
      {component.label && <span className="font-pixel">{component.label}</span>}
      <time className="font-pixel" style={{ fontSize: '1.25rem' }}>
        {fmt(seconds)}
      </time>
      <button type="button" className="retro-btn" style={{ minHeight: 44 }} onClick={() => setRunning((r) => !r)}>
        {running ? 'Stop' : 'Start'}
      </button>
    </div>
  )
}

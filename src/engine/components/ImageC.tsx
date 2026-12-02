import type { Component } from '../../schema/stack'
import type { ComponentProps } from '../CardRenderer'

export function ImageC({ component }: ComponentProps<Extract<Component, { type: 'image' }>>) {
  return <img src={component.src} alt={component.alt ?? ''} style={{ maxWidth: '100%' }} />
}

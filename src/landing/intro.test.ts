// @vitest-environment happy-dom
// Back to intro: the owner home screen can show the landing stack again (living-stack task 16).
import 'fake-indexeddb/auto'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import App from '../App'
import { db } from '../data/db'
import { hasReturningFlag, setReturningFlag } from './returningFlag'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLElement

beforeEach(async () => {
  window.history.replaceState(null, '', '/')
  await db.delete()
  await db.open()
  await setReturningFlag(db)
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

async function until(cond: () => boolean) {
  for (let i = 0; i < 200 && !cond(); i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10))
    })
  }
}
const button = (text: string) =>
  Array.from(host.querySelectorAll('button')).find((b) => b.textContent === text) as HTMLButtonElement | undefined
const onHome = () => button('Back to intro') !== undefined
const onLanding = () => button('Open my apps') !== undefined

async function mountHome() {
  await act(async () => {
    root.render(createElement(App))
  })
  await until(onHome)
  expect(onHome()).toBe(true)
}

describe('Back to intro', () => {
  it('has a 44 px button at the top of the home screen', async () => {
    await mountHome()
    const b = button('Back to intro')!
    expect(b.style.minHeight).toBe('44px')
    expect(b.style.minWidth).toBe('44px')
    // Above the POCKET STACKS card and before every other home control.
    const heading = host.querySelector('h1')!
    expect(b.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('shows the landing stack again and keeps the returning flag and the data', async () => {
    await mountHome()
    const stacksBefore = await db.stacks.count()
    await act(async () => {
      button('Back to intro')!.click()
    })
    await until(onLanding)
    expect(onLanding()).toBe(true)
    expect(onHome()).toBe(false)
    expect(await hasReturningFlag(db)).toBe(true)
    expect(await db.stacks.count()).toBe(stacksBefore)
  })

  it('"Open my apps" returns to the home screen', async () => {
    await mountHome()
    await act(async () => {
      button('Back to intro')!.click()
    })
    await until(onLanding)
    await act(async () => {
      button('Open my apps')!.click()
    })
    await until(onHome)
    expect(onHome()).toBe(true)
    expect(onLanding()).toBe(false)
  })

  it('the browser Back button from the intro returns to the home screen', async () => {
    await mountHome()
    const depth = window.history.length
    await act(async () => {
      button('Back to intro')!.click()
    })
    await until(onLanding)
    expect(window.history.length).toBe(depth + 1)
    await act(async () => {
      window.history.back()
    })
    await until(onHome)
    expect(onHome()).toBe(true)
    expect(onLanding()).toBe(false)
  })
})

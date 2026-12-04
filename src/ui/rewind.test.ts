import 'fake-indexeddb/auto'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PocketStacksDB, type Patch } from '../data/db'
import { getVersionsForStack } from '../data/repositories/stackVersionsRepo'
import { applyPatch, buildVersionSnapshot, restoreToVersion, undoLastPatch } from '../data/versionHistory'
import { StackSchema, type Stack } from '../schema/stack'
import cafe from '../stacks/cafe.json'
import { RewindSlider, patchLabel, stepText, type RewindStep } from './RewindSlider'
import { RewindPreview, VersionHistorySheet } from './VersionHistorySheet'

const STACK_ID = 's'
const base = StackSchema.parse(cafe)
const cardId = base.cards[0]!.id
const baseTitle = base.cards[0]!.title

let n = 0
let db: PocketStacksDB

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2024-06-01T00:00:00.000Z') })
  db = new PocketStacksDB(`rewind-test-${n++}`)
  await db.stacks.put({ id: STACK_ID, name: 'Shop', createdAt: '2024-01-01T00:00:00.000Z', stack: structuredClone(base) })
})
afterEach(() => {
  db.close()
  vi.useRealTimers()
})

const stored = async (): Promise<Stack> => (await db.stacks.get(STACK_ID))!.stack

async function rename(title: string): Promise<void> {
  vi.advanceTimersByTime(10)
  const old = (await stored()).cards[0]!.title
  await applyPatch(
    STACK_ID,
    { type: 'renameCard', cardId, newTitle: title, oldTitle: old },
    { type: 'renameCard', cardId, newTitle: old, oldTitle: title },
    db,
  )
}

const steps: RewindStep[] = [
  { versionId: 'a', createdAt: '2024-06-01T00:00:00.000Z', patch: { type: 'addQuestion', question: { id: 'q', label: 'L', from: 'x' } } as Patch },
  { versionId: 'b', createdAt: '2024-06-02T00:00:00.000Z', patch: { type: 'renameCard', cardId: 'c', newTitle: 'New', oldTitle: 'Old' } },
  { versionId: null, createdAt: null, patch: null },
]

const slider = (value: number, disabled = false) =>
  renderToStaticMarkup(createElement(RewindSlider, { steps, value, onChange: () => {}, disabled }))

describe('RewindSlider', () => {
  it('is a native range with one step per version plus the current Stack, 44px tall (REQ-15.1, 15.2)', () => {
    const html = slider(2)
    expect(html).toContain('type="range"')
    expect(html).toContain('min="0"')
    expect(html).toContain('max="2"')
    expect(html).toContain('step="1"')
    expect(html).toContain('value="2"')
    expect(html).toContain('min-height: 44px')
    expect(html).not.toMatch(/<input[^>]*disabled/)
  })

  it('orders steps oldest first with the current Stack at the right end (REQ-15.1)', () => {
    expect(stepText(steps[0]!)).toContain('Added a question')
    expect(stepText(steps[1]!)).toContain('Renamed card to New')
    expect(stepText(steps[2]!)).toBe('Now, current version')
    expect(slider(2)).toContain('aria-valuetext="Now, current version"')
  })

  it('gives aria-valuetext with time and patch summary, never the raw type (REQ-15.2)', () => {
    const html = slider(1)
    expect(html).toContain('Renamed card to New')
    expect(html).not.toContain('renameCard')
    expect(stepText(steps[1]!)).toContain(new Date(steps[1]!.createdAt!).toLocaleString())
    expect(patchLabel({ type: 'restoreStack', stack: base, previous: base })).toBe('Restored an earlier version')
  })

  it('is keyboard operable through the native range input (REQ-15.2)', () => {
    // A native range handles arrows, Home and End itself; it must be focusable, stepped by 1 and bounded.
    const html = slider(0)
    expect(html).not.toContain('tabindex="-1"')
    expect(html).toContain('min="0"')
    expect(html).toContain('max="2"')
    expect(html).toContain('step="1"')
  })

  it('clamps an out-of-range value into the steps', () => {
    expect(slider(99)).toContain('value="2"')
    expect(slider(-3)).toContain('value="0"')
  })
})

describe('VersionHistorySheet empty state', () => {
  it('disables the slider and says there is nothing to rewind (REQ-15.12)', () => {
    const html = renderToStaticMarkup(createElement(VersionHistorySheet, { stackId: STACK_ID, db, onClose: () => {} }))
    expect(html).toContain('Nothing to rewind')
    expect(html).toMatch(/<input[^>]*type="range"[^>]*disabled/)
    expect(html).not.toContain('Restore this version')
  })
})

describe('Rewind data behaviour', () => {
  it('previewing a snapshot changes no stored row (REQ-15.3)', async () => {
    await rename('One')
    await rename('Two')
    const dump = async () => ({
      stacks: await db.stacks.toArray(),
      versions: await db.stackVersions.toArray(),
      records: await db.records.toArray(),
    })
    const before = structuredClone(await dump())
    const versions = await getVersionsForStack(db, STACK_ID)
    const oldest = versions[versions.length - 1]!
    const snap = buildVersionSnapshot(await stored(), versions, oldest.id)
    expect(snap.cards[0]!.title).toBe('One')
    renderToStaticMarkup(createElement(RewindPreview, { stack: snap, db }))
    expect(await dump()).toEqual(before)
  })

  it('a failed restore leaves the Stack and every version row unchanged (REQ-15.9)', async () => {
    await rename('One')
    // Second version has an inverse that cannot be applied, so the snapshot build throws.
    vi.advanceTimersByTime(10)
    await applyPatch(
      STACK_ID,
      { type: 'renameCard', cardId, newTitle: 'Two', oldTitle: 'One' },
      { type: 'removeField', collectionName: 'nope', fieldName: 'nope' },
      db,
    )
    const stackBefore = structuredClone(await stored())
    const versionsBefore = structuredClone(await db.stackVersions.toArray())
    const oldest = (await getVersionsForStack(db, STACK_ID)).at(-1)!

    await expect(restoreToVersion(STACK_ID, oldest.id, db)).rejects.toThrow()
    expect(await stored()).toEqual(stackBefore)
    expect(await db.stackVersions.toArray()).toEqual(versionsBefore)

    await expect(restoreToVersion(STACK_ID, 'missing', db)).rejects.toThrow()
    expect(await stored()).toEqual(stackBefore)
    expect(await db.stackVersions.toArray()).toEqual(versionsBefore)
  })

  it('Undo undoes a Rewind and keeps the older versions (REQ-15.7)', async () => {
    await rename('One')
    await rename('Two')
    const original = structuredClone(await stored())
    const versions = await getVersionsForStack(db, STACK_ID)
    const target = versions[1]!

    vi.advanceTimersByTime(10)
    await restoreToVersion(STACK_ID, target.id, db)
    expect((await stored()).cards[0]!.title).toBe('One')
    const after = await getVersionsForStack(db, STACK_ID)
    expect(after).toHaveLength(versions.length + 1)
    expect(after[0]!.patch.type).toBe('restoreStack')

    await undoLastPatch(STACK_ID, db)
    expect(await stored()).toEqual(original)
    expect((await getVersionsForStack(db, STACK_ID)).map((v) => v.id)).toEqual(versions.map((v) => v.id))
  })

  it('restores a snapshot whose Image_Row is missing and shows a Drawn_Pattern (REQ-15.10)', async () => {
    const imageId = 'A'.repeat(22)
    const withImage = structuredClone(base)
    const first = withImage.storefront!.products[0]!
    first.imageId = imageId
    first.emoji = '🍩'
    await db.stacks.put({ id: STACK_ID, name: 'Shop', createdAt: '2024-01-01T00:00:00.000Z', stack: withImage })
    expect(await db.images.get(imageId)).toBeUndefined()

    await rename('One')
    await rename('Two')
    const versions = await getVersionsForStack(db, STACK_ID)
    vi.advanceTimersByTime(10)
    await restoreToVersion(STACK_ID, versions[1]!.id, db)

    const restored = await stored()
    expect(restored.storefront!.products[0]!.imageId).toBe(imageId)
    const html = renderToStaticMarkup(createElement(RewindPreview, { stack: restored, db }))
    expect(html).toContain('data-pattern=')
    expect(html).not.toContain('<img')
    expect(html).not.toContain('🍩')
    expect(baseTitle).toBeTruthy()
  })
})

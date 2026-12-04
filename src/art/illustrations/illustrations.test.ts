import { describe, expect, it } from 'vitest'
import { sceneGrid, scenePath, SCENE_IDS } from './scenes'
import { galleryScene } from './galleryScene'

describe('illustrations', () => {
  it('every scene is at least 64x64, one merged path, deterministic and not empty', () => {
    for (const id of SCENE_IDS) {
      const g = sceneGrid(id)
      expect(g.w).toBeGreaterThanOrEqual(64)
      expect(g.h).toBeGreaterThanOrEqual(64)
      const { path } = scenePath(id)
      expect(path.startsWith('M')).toBe(true)
      expect(path.match(/M/g)?.length).toBe(1)
      expect(g.inkCount()).toBeGreaterThan(400)
      expect(sceneGrid(id).toPath()).toBe(path)
    }
  })
  it('maps gallery businesses to their own scene', () => {
    expect(galleryScene({ id: 'starter-cafe', name: 'Café' })).toBe('cafe')
    expect(galleryScene({ id: 'starter-tailor-tracker', name: 'Tailor' })).toBe('tailor')
    expect(galleryScene({ id: 'starter-salon', name: 'Salon' })).toBe('salon')
    expect(galleryScene({ id: 'starter-grocery', name: 'Grocery' })).toBe('grocery')
  })
})

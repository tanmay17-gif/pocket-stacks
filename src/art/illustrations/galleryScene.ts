import type { SceneId } from './scenes'

/** The scene drawn for a Gallery business: matched by id, then by name, else a generic shop. */
export function galleryScene(entry: { id: string; name: string }): SceneId {
  const key = `${entry.id} ${entry.name}`.toLowerCase()
  if (key.includes('cafe') || key.includes('café')) return 'cafe'
  if (key.includes('tailor')) return 'tailor'
  if (key.includes('salon')) return 'salon'
  if (key.includes('grocery')) return 'grocery'
  return 'shop'
}

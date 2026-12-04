import { scenePath, type SceneId } from './scenes'

export interface IllustrationProps {
  scene: SceneId
  className?: string
}

/**
 * A 1-bit scene as one merged `<path>`. Decorative: hidden from assistive technology, pixel-crisp,
 * ink in `currentColor`, scales to its container.
 */
export function Illustration({ scene, className }: IllustrationProps) {
  const { path, size } = scenePath(scene)
  return (
    <svg
      className={className}
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
      data-scene={scene}
    >
      <path d={path} />
    </svg>
  )
}

export default Illustration

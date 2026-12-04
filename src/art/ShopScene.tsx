import { shopKind, shopScene } from './shopScene'
export interface ShopSceneProps {
  /** The shop name. Only its words are read, to pick the scene. */
  readonly shopName: string
  /** Product categories. Only their words are read. */
  readonly categories?: readonly string[]
  readonly className?: string
}
/**
 * Decorative 1-bit shopfront. Every tone is a class that CSS maps to a theme
 * variable, so the scene takes its colours from the active theme. Hidden from
 * assistive technology: the shop name is real text on the signboard next to it.
 */
export function ShopScene({ shopName, categories = [], className }: ShopSceneProps) {
  const spec = shopScene(shopKind(shopName, categories))
  return (
    <svg
      className={className}
      viewBox={`0 0 ${spec.width} ${spec.height}`}
      width="100%"
      height="100%"
      preserveAspectRatio="xMidYMax slice"
      shapeRendering="crispEdges"
      aria-hidden="true"
      focusable="false"
      data-scene={spec.kind}
    >
      <defs>
        <pattern id="ps-scene-dither" width="2" height="2" patternUnits="userSpaceOnUse">
          <rect width="2" height="2" className="ps-scene__paper" />
          <rect width="1" height="1" className="ps-scene__ink" />
          <rect x="1" y="1" width="1" height="1" className="ps-scene__ink" />
        </pattern>
      </defs>
      {spec.rects.map((rc, i) => (
        <rect
          key={i}
          x={rc.x}
          y={rc.y}
          width={rc.w}
          height={rc.h}
          className={`ps-scene__${rc.tone}`}
          {...(rc.tone === 'dither' ? { fill: 'url(#ps-scene-dither)' } : {})}
        />
      ))}
    </svg>
  )
}
export default ShopScene

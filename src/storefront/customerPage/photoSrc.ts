import { useEffect, useState } from 'react'
import { ImageIdSchema } from '../api/contract'
import { fetchLocalDevImageAddress, getApiBaseUrl, isLocalDevMode } from '../api/storefrontClient'

/** Public photo address: `<api base>/storefronts/<slug>/images/<imageId>`. Undefined when it cannot be built. */
export function buildPhotoUrl(baseUrl: string, slug: string, imageId: string | undefined): string | undefined {
  if (!baseUrl || !slug || imageId === undefined || !ImageIdSchema.safeParse(imageId).success) return undefined
  return `${baseUrl}/storefronts/${encodeURIComponent(slug)}/images/${encodeURIComponent(imageId)}`
}

/**
 * Resolves the address of one product photo. Production builds use the API URL; local-dev builds ask
 * the Local_Dev_API for a `data:` address. `undefined` means "show the Drawn_Pattern".
 */
export function useApiPhotoSrc(slug: string | undefined, imageId: string | undefined): string | undefined {
  const [localSrc, setLocalSrc] = useState<{ key: string; src: string } | undefined>(undefined)
  const local = isLocalDevMode()
  const key = slug !== undefined && imageId !== undefined ? `${slug}/${imageId}` : undefined
  useEffect(() => {
    if (!local || slug === undefined || imageId === undefined || key === undefined) return
    if (!ImageIdSchema.safeParse(imageId).success) return
    let cancelled = false
    void fetchLocalDevImageAddress(slug, imageId).then((src) => {
      if (!cancelled && src) setLocalSrc({ key, src })
    })
    return () => {
      cancelled = true
    }
  }, [local, slug, imageId, key])
  if (slug === undefined) return undefined
  if (local) return localSrc && localSrc.key === key ? localSrc.src : undefined
  return buildPhotoUrl(getApiBaseUrl(), slug, imageId)
}

/**
 * Resolves the address of the shop's cover photo, the same way as a product photo (the cover is stored and
 * served like any other image). `undefined` means "use the next hero fallback".
 */
export function useCoverPhotoSrc(slug: string | undefined, coverImageId: string | undefined): string | undefined {
  return useApiPhotoSrc(slug, coverImageId)
}

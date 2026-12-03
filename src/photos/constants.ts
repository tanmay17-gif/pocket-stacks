/** Photo limits shared by the Photo_Pipeline and the Image_Endpoints. */
export const MAX_SIDE_PX = 600
export const MIN_SIDE_PX = 160
export const MAX_PHOTO_BYTES = 40_960
export const MAX_SOURCE_BYTES = 15 * 1024 * 1024
export const PHOTO_MIME_TYPES = ['image/webp', 'image/jpeg'] as const
export type PhotoMimeType = (typeof PHOTO_MIME_TYPES)[number]

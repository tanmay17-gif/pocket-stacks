import { useEffect, useId, useMemo, useState } from 'react'
import type { CSSProperties } from 'react'
import type { PocketStacksDB } from '../data/db'
import { applyPatch } from '../data/versionHistory'
import type { Stack } from '../schema/stack'
import {
  CURRENCIES,
  MAX_PRODUCTS,
  buildStorefrontPatch,
  defaultStorefront,
  draftToStorefront,
  newProductId,
  storefrontToDraft,
  type ProductDraft,
  type ShopDraft,
} from '../storefront/shopEditor'
import { resolveCanonicalThemeId } from '../storefront/theme/themes'
import { getPublication } from '../storefront/publicationStore'
import { PhotoField } from './PhotoField'
import { ThemePicker } from './ThemePicker'
import { ThemePreview, draftToPreviewStorefront, useLocalPhotoUrls } from './ThemePreview'

export interface ShopEditorProps {
  stack: Stack
  stackId: string
  db: PocketStacksDB
  /** Called after a successful save with a short message for the notice bar. */
  onSaved: (message: string) => void
  onClose: () => void
}

// 16px text stops iOS from zooming into inputs. 44px is the minimum tap target.
const INPUT: CSSProperties = {
  minHeight: 44,
  boxSizing: 'border-box',
  width: '100%',
  padding: '0 8px',
  border: '2px solid #000',
  borderRadius: 0,
  background: '#fff',
  font: 'inherit',
  fontSize: 16,
}
const LABEL: CSSProperties = { display: 'block', fontSize: 13, margin: '8px 0 2px' }
const PANEL: CSSProperties = { background: '#fff', border: '2px solid #000', boxShadow: '3px 3px 0 #000', padding: 12, marginBottom: 12 }


function Field({ label, children }: { label: string; children: (id: string) => React.ReactNode }) {
  const id = useId()
  return (
    <div>
      <label htmlFor={id} style={LABEL}>
        {label}
      </label>
      {children(id)}
    </div>
  )
}

/**
 * Full-screen shop editor. Edits a draft, and Save writes one storefront patch through applyPatch, so the
 * change shows in HISTORY and Undo reverses it. Nothing is written until Save.
 */
export function ShopEditor({ stack, stackId, db, onSaved, onClose }: ShopEditorProps) {
  const initial = useMemo(() => stack.storefront ?? defaultStorefront(stack), [stack])
  const [draft, setDraft] = useState<ShopDraft>(() => storefrontToDraft(initial))
  const [errors, setErrors] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const categoryListId = useId()
  const previewStorefront = useMemo(() => draftToPreviewStorefront(draft), [draft])
  const photoIds = useMemo(
    () => [
      ...new Set(
        [previewStorefront.coverImageId, ...previewStorefront.products.map((p) => p.imageId)].filter(
          (i): i is string => i !== undefined,
        ),
      ),
    ],
    [previewStorefront],
  )
  const photos = useLocalPhotoUrls(db, photoIds)

  useEffect(() => {
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previous
    }
  }, [])

  const set = <K extends keyof ShopDraft>(key: K, value: ShopDraft[K]) => setDraft((d) => ({ ...d, [key]: value }))
  const setProduct = (id: string, change: Partial<ProductDraft>) =>
    setDraft((d) => ({ ...d, products: d.products.map((p) => (p.id === id ? { ...p, ...change } : p)) }))
  const addProduct = () =>
    setDraft((d) => {
      if (d.products.length >= MAX_PRODUCTS) return d
      const last = d.products[d.products.length - 1]
      const blank: ProductDraft = {
        id: newProductId(d.products),
        name: '',
        description: '',
        price: '',
        category: last?.category ?? '',
        emoji: '',
        available: true,
      }
      return { ...d, products: [...d.products, blank] }
    })
  const removeProduct = (id: string) => setDraft((d) => ({ ...d, products: d.products.filter((p) => p.id !== id) }))

  const categories = [...new Set(draft.products.map((p) => p.category.trim()).filter(Boolean))]
  const currencies = CURRENCIES.includes(draft.currency as (typeof CURRENCIES)[number])
    ? [...CURRENCIES]
    : [draft.currency, ...CURRENCIES]

  const save = async () => {
    const result = draftToStorefront(draft)
    if (!result.ok) {
      setErrors(result.errors)
      return
    }
    const change = buildStorefrontPatch(stack.storefront, result.storefront)
    if (!change) {
      onClose()
      return
    }
    setBusy(true)
    setErrors([])
    try {
      await applyPatch(stackId, change.patch, change.inverse, db)
      let message = 'Shop saved. Use HISTORY to undo. Tap PUBLISH to update your live shop.'
      const themeChanged =
        stack.storefront !== undefined &&
        resolveCanonicalThemeId(stack.storefront.themeId) !== resolveCanonicalThemeId(result.storefront.themeId)
      if (themeChanged && (await getPublication(db, stackId).catch(() => undefined))) {
        message = 'Shop saved. The new theme goes live after your next Publish update. Use HISTORY to undo.'
      }
      onSaved(message)
      onClose()
    } catch {
      setErrors(['Could not save the shop. Nothing was changed.'])
      setBusy(false)
    }
  }

  return (
    <div
      role="dialog"
      aria-label="Shop editor"
      aria-modal="true"
      className="font-body dither"
      style={{ position: 'fixed', inset: 0, zIndex: 60, overflowY: 'auto', WebkitOverflowScrolling: 'touch' }}
    >
      <div style={{ maxWidth: 384, margin: '0 auto', padding: 12 }}>
        <div style={{ ...PANEL, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <h2 className="font-pixel" style={{ margin: 0, fontSize: '1.1rem' }}>
            SHOP
          </h2>
          <button type="button" className="retro-btn" style={{ minWidth: 44 }} onClick={onClose}>
            CANCEL
          </button>
        </div>

        {errors.length > 0 && (
          <div role="alert" style={{ ...PANEL, borderColor: '#b00020' }}>
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          </div>
        )}

        <section style={PANEL} aria-label="Shop details">
          <Field label="Shop name">
            {(id) => <input id={id} style={INPUT} value={draft.shopName} maxLength={100} onChange={(e) => set('shopName', e.target.value)} />}
          </Field>
          <Field label="Tagline (optional)">
            {(id) => <input id={id} style={INPUT} value={draft.tagline} maxLength={150} onChange={(e) => set('tagline', e.target.value)} />}
          </Field>
          <Field label="Currency">
            {(id) => (
              <select id={id} style={INPUT} value={draft.currency} onChange={(e) => set('currency', e.target.value)}>
                {currencies.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="WhatsApp number (optional)">
            {(id) => (
              <input
                id={id}
                style={INPUT}
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="919876543210"
                value={draft.whatsapp}
                maxLength={20}
                onChange={(e) => set('whatsapp', e.target.value)}
              />
            )}
          </Field>
          <p style={{ fontSize: 13, margin: '4px 0 0' }}>Customers will see this number when you publish.</p>
          <p style={{ ...LABEL, marginTop: 12 }}>
            Theme
          </p>
          <ThemePicker value={draft.themeId} onChange={(id) => set('themeId', id)} />
          <p style={{ ...LABEL, marginTop: 12 }}>Preview (not saved until you tap SAVE)</p>
          <ThemePreview themeId={draft.themeId} draft={previewStorefront} photos={photos} />
        </section>

        <section style={PANEL} aria-label="Cover photo">
          <p style={{ ...LABEL, marginTop: 0 }}>Cover photo (optional)</p>
          <PhotoField
            db={db}
            stackId={stackId}
            kind="cover"
            productName={draft.shopName}
            imageId={draft.coverImageId}
            photoUrl={draft.coverImageId === undefined ? undefined : photos.get(draft.coverImageId)}
            onChange={(coverImageId) =>
              setDraft((d) => {
                const { coverImageId: _old, ...rest } = d
                return coverImageId === undefined ? rest : { ...rest, coverImageId }
              })
            }
          />
        </section>

        <h3 className="font-pixel" style={{ margin: '0 0 8px', fontSize: '1rem' }}>
          PRODUCTS ({draft.products.length}/{MAX_PRODUCTS})
        </h3>
        <datalist id={categoryListId}>
          {categories.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
        {draft.products.length === 0 && <p style={{ margin: '0 0 8px' }}>No products yet. Add your first one.</p>}
        {draft.products.map((p, i) => (
          <section key={p.id} style={PANEL} aria-label={`Product ${i + 1}`}>
            <PhotoField
              db={db}
              stackId={stackId}
              productName={p.name}
              imageId={p.imageId}
              photoUrl={p.imageId === undefined ? undefined : photos.get(p.imageId)}
              onChange={(imageId) => setDraft((d) => ({ ...d, products: d.products.map((q) => {
                if (q.id !== p.id) return q
                const { imageId: _old, ...rest } = q
                return imageId === undefined ? rest : { ...rest, imageId }
              }) }))}
            />
            <div style={{ display: 'flex', gap: 8 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <Field label="Name">
                  {(id) => <input id={id} style={INPUT} value={p.name} maxLength={100} onChange={(e) => setProduct(p.id, { name: e.target.value })} />}
                </Field>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <Field label={`Price (${draft.currency})`}>
                  {(id) => (
                    <input
                      id={id}
                      style={INPUT}
                      inputMode="decimal"
                      placeholder="0.00"
                      value={p.price}
                      onChange={(e) => setProduct(p.id, { price: e.target.value })}
                    />
                  )}
                </Field>
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <Field label="Category">
                  {(id) => (
                    <input
                      id={id}
                      style={INPUT}
                      list={categoryListId}
                      value={p.category}
                      maxLength={100}
                      onChange={(e) => setProduct(p.id, { category: e.target.value })}
                    />
                  )}
                </Field>
              </div>
            </div>
            <Field label="Description (optional)">
              {(id) => (
                <input id={id} style={INPUT} value={p.description} maxLength={300} onChange={(e) => setProduct(p.id, { description: e.target.value })} />
              )}
            </Field>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 10 }}>
              <button
                type="button"
                role="switch"
                aria-checked={p.available}
                className="retro-btn"
                style={{ background: p.available ? '#000' : '#fff', color: p.available ? '#fff' : '#000', minWidth: 44 }}
                onClick={() => setProduct(p.id, { available: !p.available })}
              >
                {p.available ? 'AVAILABLE' : 'SOLD OUT'}
              </button>
              <button type="button" className="retro-btn" aria-label={`Delete ${p.name || `product ${i + 1}`}`} onClick={() => removeProduct(p.id)}>
                DELETE
              </button>
            </div>
          </section>
        ))}
        <button
          type="button"
          className="retro-btn"
          style={{ width: '100%', marginBottom: 12 }}
          disabled={draft.products.length >= MAX_PRODUCTS}
          onClick={addProduct}
        >
          + ADD PRODUCT
        </button>

        <div style={{ position: 'sticky', bottom: 0, ...PANEL, display: 'flex', gap: 8 }}>
          <button type="button" className="retro-btn" style={{ flex: 1 }} onClick={onClose}>
            CANCEL
          </button>
          <button
            type="button"
            className="retro-btn"
            style={{ flex: 1, background: '#000', color: '#fff' }}
            disabled={busy}
            onClick={() => void save()}
          >
            {busy ? 'SAVING…' : 'SAVE'}
          </button>
        </div>
      </div>
    </div>
  )
}

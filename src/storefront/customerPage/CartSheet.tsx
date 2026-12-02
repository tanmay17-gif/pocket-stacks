import { useEffect, useRef, useState } from 'react'
import type { Order } from '../api/contract'
import { createOrder, RateLimitedError, StorefrontApiError } from '../api/storefrontClient'
import type { Storefront } from '../../schema/stack'
import { cartDisplayTotal, type CartLine } from './cart'
import { validateCheckoutForm, type CheckoutErrors, type CheckoutFormState } from './checkoutForm'
import { formatMinorUnits } from './formatMoney'
import { createRequestIdHolder } from './requestId'
import { QuantityStepper } from './QuantityStepper'

const EMPTY_FORM: CheckoutFormState = { name: '', phone: '', address: '', note: '' }

function describeFailure(err: unknown, storefront: Storefront): string {
  if (err instanceof RateLimitedError) return 'Too many orders right now. Please wait a moment and try again.'
  if (err instanceof StorefrontApiError) {
    if (err.status === 0) return 'No connection. Your cart is saved. Please try again.'
    if (err.productId) {
      const p = storefront.products.find((x) => x.id === err.productId)
      return `${p ? p.name : 'An item'} is no longer available. Please remove it and try again.`
    }
  }
  return 'We could not place your order. Your cart is saved. Please try again.'
}

function Field({
  id,
  label,
  error,
  children,
}: {
  id: string
  label: string
  error?: string
  children: React.ReactNode
}) {
  return (
    <div className="ps-field">
      <label htmlFor={id}>{label}</label>
      {children}
      {error && (
        <p id={`${id}-error`} className="ps-error">
          {error}
        </p>
      )}
    </div>
  )
}

export function CartSheet({
  slug,
  storefront,
  cart,
  onCartChange,
  onClose,
  onPlaced,
}: {
  slug: string
  storefront: Storefront
  cart: CartLine[]
  onCartChange: (cart: CartLine[]) => void
  onClose: () => void
  onPlaced: (order: Order) => void
}) {
  const [form, setForm] = useState<CheckoutFormState>(EMPTY_FORM)
  const [errors, setErrors] = useState<CheckoutErrors | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const holder = useRef(createRequestIdHolder())
  const closeRef = useRef<HTMLButtonElement>(null)

  // A cart change starts a new order attempt, so the next submit gets a new clientRequestId (REQ-4.9).
  const cartKey = JSON.stringify(cart)
  const lastCartKey = useRef(cartKey)
  useEffect(() => {
    if (lastCartKey.current !== cartKey) {
      lastCartKey.current = cartKey
      holder.current.reset()
    }
  }, [cartKey])

  useEffect(() => {
    closeRef.current?.focus()
  }, [])

  const byId = new Map(storefront.products.map((p) => [p.id, p]))
  const total = cartDisplayTotal(cart, storefront)

  const set = (key: keyof CheckoutFormState) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }))

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (submitting) return
    const found = validateCheckoutForm(form, cart)
    setErrors(found)
    if (found) return
    setSubmitting(true)
    setFailure(null)
    try {
      const address = form.address.trim()
      const note = form.note.trim()
      const order = await createOrder(slug, {
        clientRequestId: holder.current.current(),
        customerName: form.name.trim(),
        phone: form.phone.trim(),
        ...(address ? { address } : {}),
        ...(note ? { note } : {}),
        lines: cart.map((l) => ({ productId: l.productId, quantity: l.quantity })),
      })
      holder.current.reset()
      onPlaced(order)
    } catch (err) {
      // Cart, form and clientRequestId stay as they are so a retry is the same order (REQ-4.16).
      setFailure(describeFailure(err, storefront))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="ps-sheet-backdrop">
      <div className="ps-sheet" role="dialog" aria-modal="true" aria-labelledby="ps-cart-title">
        <div className="ps-sheet__head">
          <h2 id="ps-cart-title">Your cart</h2>
          <button ref={closeRef} type="button" className="ps-btn ps-btn--secondary" onClick={onClose}>
            Close
          </button>
        </div>
        <ul className="ps-lines">
          {cart.map((line) => {
            const p = byId.get(line.productId)
            if (!p) return null
            return (
              <li key={line.productId} className="ps-line">
                <span className="ps-line__name">{p.name}</span>
                <span>{formatMinorUnits(p.priceMinorUnits * line.quantity, storefront.currency)}</span>
                <div className="ps-line__stepper">
                  <QuantityStepper product={p} cart={cart} onCartChange={onCartChange} />
                </div>
              </li>
            )
          })}
        </ul>
        <p className="ps-total">
          <span>Total</span>
          <span>{formatMinorUnits(total, storefront.currency)}</span>
        </p>
        {errors?.cart && <p className="ps-error">{errors.cart}</p>}
        <form className="ps-form" onSubmit={(e) => void submit(e)} noValidate>
          <Field id="ps-name" label="Name" error={errors?.name}>
            <input
              id="ps-name"
              className="ps-input"
              value={form.name}
              onChange={set('name')}
              autoComplete="name"
              required
              aria-required="true"
              aria-invalid={errors?.name ? 'true' : undefined}
              aria-describedby={errors?.name ? 'ps-name-error' : undefined}
            />
          </Field>
          <Field id="ps-phone" label="Phone" error={errors?.phone}>
            <input
              id="ps-phone"
              className="ps-input"
              type="tel"
              value={form.phone}
              onChange={set('phone')}
              autoComplete="tel"
              required
              aria-required="true"
              aria-invalid={errors?.phone ? 'true' : undefined}
              aria-describedby={errors?.phone ? 'ps-phone-error' : undefined}
            />
          </Field>
          <Field id="ps-address" label="Address (optional)" error={errors?.address}>
            <textarea
              id="ps-address"
              className="ps-input"
              rows={2}
              value={form.address}
              onChange={set('address')}
              autoComplete="street-address"
              aria-invalid={errors?.address ? 'true' : undefined}
              aria-describedby={errors?.address ? 'ps-address-error' : undefined}
            />
          </Field>
          <Field id="ps-note" label="Note (optional)" error={errors?.note}>
            <textarea
              id="ps-note"
              className="ps-input"
              rows={2}
              value={form.note}
              onChange={set('note')}
              aria-invalid={errors?.note ? 'true' : undefined}
              aria-describedby={errors?.note ? 'ps-note-error' : undefined}
            />
          </Field>
          {failure && (
            <p className="ps-message ps-message--error" role="alert">
              {failure}
            </p>
          )}
          <button type="submit" className="ps-btn" disabled={submitting}>
            {submitting ? 'Placing order...' : failure ? 'Try again' : 'Place order'}
          </button>
        </form>
      </div>
    </div>
  )
}

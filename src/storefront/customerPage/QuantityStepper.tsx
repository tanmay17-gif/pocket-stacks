import type { Product } from '../../schema/stack'
import { addToCart, MAX_LINE_QUANTITY, setQuantity, type CartLine } from './cart'

/** Add button that turns into a - / count / + stepper once the product is in the cart (REQ-4.5, 4.6). */
export function QuantityStepper({
  product,
  cart,
  onCartChange,
}: {
  product: Product
  cart: CartLine[]
  onCartChange: (cart: CartLine[]) => void
}) {
  const qty = cart.find((l) => l.productId === product.id)?.quantity ?? 0
  if (!product.available) {
    return (
      <button type="button" className="ps-btn" disabled aria-label={`${product.name} is unavailable`}>
        Add
      </button>
    )
  }
  if (qty === 0) {
    return (
      <button
        type="button"
        className="ps-btn"
        aria-label={`Add ${product.name}`}
        onClick={() => onCartChange(addToCart(cart, product))}
      >
        Add
      </button>
    )
  }
  return (
    <div className="ps-stepper">
      <button
        type="button"
        className="ps-btn ps-btn--secondary"
        aria-label={`Remove one ${product.name}`}
        onClick={() => onCartChange(setQuantity(cart, product.id, qty - 1))}
      >
        -
      </button>
      <span className="ps-stepper__count" aria-live="polite">
        {qty}
      </span>
      <button
        type="button"
        className="ps-btn ps-btn--secondary"
        aria-label={`Add one more ${product.name}`}
        disabled={qty >= MAX_LINE_QUANTITY}
        onClick={() => onCartChange(setQuantity(cart, product.id, qty + 1))}
      >
        +
      </button>
    </div>
  )
}

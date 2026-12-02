// Checkout form validation (REQ-4.7, 4.8). Pure; messages are shown beside the field.
import type { CartLine } from './cart'

export interface CheckoutFormState {
  name: string
  phone: string
  address: string
  note: string
}

export interface CheckoutErrors {
  name?: string
  phone?: string
  address?: string
  note?: string
  cart?: string
}

/** Digits with an optional leading + and common separators; 5 to 20 characters overall. */
const PHONE_CHARS = /^\+?[0-9 ()-]+$/

/** Returns field errors, or null when the form and cart can be submitted. */
export function validateCheckoutForm(form: CheckoutFormState, cart: CartLine[]): CheckoutErrors | null {
  const errors: CheckoutErrors = {}
  const name = form.name.trim()
  const phone = form.phone.trim()

  if (name.length === 0) errors.name = 'Please enter your name.'
  else if (name.length > 200) errors.name = 'Name is too long.'

  if (phone.length === 0) errors.phone = 'Please enter your phone number.'
  else {
    const digits = phone.replace(/\D/g, '')
    if (!PHONE_CHARS.test(phone) || digits.length < 5 || phone.length > 20) {
      errors.phone = 'Please enter a valid phone number.'
    }
  }

  if (form.address.length > 500) errors.address = 'Address is too long.'
  if (form.note.length > 500) errors.note = 'Note is too long.'
  if (cart.length === 0) errors.cart = 'Your cart is empty.'

  return Object.keys(errors).length > 0 ? errors : null
}

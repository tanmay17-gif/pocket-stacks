/**
 * The format description the model gets in its system prompt. The Stack, Field, Component, ButtonAction, Card,
 * Question, Settings, Storefront and Product shapes and all their limits are generated from the Zod schemas in
 * src/schema/stack.ts, so the prompt cannot drift from what validation accepts. The patch shapes and the
 * examples are written by hand and checked against the schemas by tests.
 */
import { z } from 'zod'
import {
  ButtonActionSchema,
  CardSchema,
  ComponentSchema,
  FieldSchema,
  ProductSchema,
  QuestionSchema,
  SettingsSchema,
  StackSchema,
  StorefrontSchema,
} from '../src/schema/stack.js'

// ---------------------------------------------------------------------------
// Schema -> compact type text
// ---------------------------------------------------------------------------

interface Def {
  type: string
  [key: string]: unknown
}
// Zod 4 keeps its structure in `_zod.def`. This is the only place that reads it.
const defOf = (s: z.ZodType): Def => (s as unknown as { _zod: { def: Def } })._zod.def
const isOptional = (s: z.ZodType): boolean => defOf(s).type === 'optional'
const unwrapOptional = (s: z.ZodType): z.ZodType => (isOptional(s) ? (defOf(s).innerType as z.ZodType) : s)

const NAMES = new Map<z.ZodType, string>([
  [FieldSchema, 'Field'],
  [ComponentSchema, 'Component'],
  [ButtonActionSchema, 'ButtonAction'],
  [CardSchema, 'Card'],
  [QuestionSchema, 'Question'],
  [SettingsSchema, 'Settings'],
  [StorefrontSchema, 'Storefront'],
  [ProductSchema, 'Product'],
])

const HUGE = 1e15 // Zod's "safe integer" bounds are not real limits.

function range(min: number | undefined, max: number | undefined, unit: string): string {
  const lo = min !== undefined && min > -HUGE && min > 0 ? min : undefined
  const hi = max !== undefined && max < HUGE ? max : undefined
  if (lo !== undefined && hi !== undefined) return lo === hi ? `exactly ${lo}${unit}` : `${lo}-${hi}${unit}`
  if (hi !== undefined) return `max ${hi}${unit}`
  if (lo !== undefined) return `min ${lo}${unit}`
  return ''
}

function jsonOf(s: z.ZodType): Record<string, unknown> {
  return z.toJSONSchema(s, { unrepresentable: 'any', cycles: 'ref' }) as Record<string, unknown>
}

function scalar(s: z.ZodType): string {
  const j = jsonOf(s)
  const num = (k: string) => (typeof j[k] === 'number' ? (j[k] as number) : undefined)
  if (j.type === 'string') {
    const r = range(num('minLength'), num('maxLength'), ' chars')
    return r ? `string (${r})` : 'string'
  }
  if (j.type === 'integer' || j.type === 'number') {
    const lo = num('minimum')
    const hi = num('maximum')
    const parts = [lo !== undefined && lo > -HUGE ? `>=${lo}` : '', hi !== undefined && hi < HUGE ? `<=${hi}` : ''].filter(Boolean)
    return `${j.type}${parts.length ? ` (${parts.join(', ')})` : ''}`
  }
  if (j.type === 'boolean') return 'boolean'
  return 'unknown'
}

/** Inline type text. Named schemas print as their name. */
function inline(s: z.ZodType): string {
  const name = NAMES.get(s)
  if (name) return name
  const def = defOf(s)
  switch (def.type) {
    case 'optional':
      return inline(def.innerType as z.ZodType)
    case 'literal':
      return JSON.stringify((def.values as unknown[])[0])
    case 'enum':
      return Object.values(def.entries as Record<string, string>)
        .map((v) => JSON.stringify(v))
        .join(' | ')
    case 'object': {
      const shape = (s as unknown as { shape: Record<string, z.ZodType> }).shape
      const props = Object.entries(shape).map(([k, v]) => `${k}${isOptional(v) ? '?' : ''}: ${inline(unwrapOptional(v))}`)
      return `{ ${props.join(', ')} }`
    }
    case 'array': {
      const j = jsonOf(s)
      const r = range(j.minItems as number | undefined, j.maxItems as number | undefined, '')
      const el = inline(def.element as z.ZodType)
      return `${el.includes(' ') && !NAMES.has(def.element as z.ZodType) ? `(${el})` : el}[]${r ? ` (${r} items)` : ''}`
    }
    case 'record':
      return `{ "<${scalar(def.keyType as z.ZodType).replace(/^string/, 'name')}>": ${inline(def.valueType as z.ZodType)} }`
    default:
      return scalar(s)
  }
}

/** The variants of a union (possibly behind z.lazy), one per line. */
function variantsOf(s: z.ZodType): z.ZodType[] {
  const def = defOf(s)
  if (def.type === 'lazy') return variantsOf((def.getter as () => z.ZodType)())
  if (def.type === 'union') return def.options as z.ZodType[]
  return [s]
}

function expand(s: z.ZodType): string {
  return variantsOf(s)
    .map((v) => `  ${inlineExpanded(v)}`)
    .join('\n')
}
/** Like `inline`, but never collapses `v` itself to its name. */
function inlineExpanded(v: z.ZodType): string {
  const name = NAMES.get(v)
  if (name) NAMES.delete(v)
  try {
    return inline(v)
  } finally {
    if (name) NAMES.set(v, name)
  }
}

/**
 * The Storefront shape without the cover photo key. The AI never sees `coverImageId` and it is not an
 * editable field in the prompt (Requirements 4.13, 4.15).
 */
function storefrontText(): string {
  const shape = (StorefrontSchema as unknown as { shape: Record<string, z.ZodType> }).shape
  const props = Object.entries(shape)
    .filter(([k]) => k !== 'coverImageId')
    .map(([k, v]) => `${k}${isOptional(v) ? '?' : ''}: ${inline(unwrapOptional(v))}`)
  return `{ ${props.join(', ')} }`
}

/** The Product shape without imageId. The AI never sees that key, even though the schema has it. */
function productText(): string {
  const shape = (ProductSchema as unknown as { shape: Record<string, z.ZodType> }).shape
  const props = Object.entries(shape)
    .filter(([k]) => k !== 'imageId')
    .map(([k, v]) => `${k}${isOptional(v) ? '?' : ''}: ${inline(unwrapOptional(v))}`)
  return `{ ${props.join(', ')} }`
}

/** The five storefront themes, one line of use each. */
export const THEME_USES: Readonly<Record<string, string>> = {
  classic: 'black and white retro look, for playful, craft or neighbourhood shops',
  modern: 'clean and light, a safe choice for most shops',
  cafe: 'warm and friendly, for cafes, bakeries, sweets and home kitchens',
  street: 'bold and loud, for street food, fashion, sneakers and youth brands',
  dark: 'dark and sleek, for electronics, salons, gyms and premium shops',
}
const THEMES_TEXT = [
  'THEMES (storefront.themeId must be exactly one of these five ids; pick the one that suits the business):',
  ...Object.entries(THEME_USES).map(([id, use]) => `- "${id}": ${use}`),
  '- When the user asks to change the look of the shop, return one setStorefront patch that changes only themeId and keeps every other storefront field the same.',
].join('\n')

function stackText(): string {
  const shape = (StackSchema as unknown as { shape: Record<string, z.ZodType> }).shape
  const lines = Object.entries(shape).map(([k, v]) => `  ${k}${isOptional(v) ? '?' : ''}: ${inline(unwrapOptional(v))}`)
  return `Stack = {\n${lines.join(',\n')}\n}`
}

// ---------------------------------------------------------------------------
// Rules that are not visible in the types
// ---------------------------------------------------------------------------

const RULES = [
  'Rules that the types alone do not show:',
  '- schemaVersion is 1 and version is 1 for a new stack.',
  '- At most 10 collections. The whole stack as JSON must be under 200 KB. At least 1 card; the FIRST card is the home card.',
  '- Card ids and collection names are short lowercase identifiers such as "home" or "sales". Field names use letters, digits and underscores only, and are unique inside a collection.',
  '- Every goto action and every list.card must name a card id that exists. Every form, table, list, chart, save, update, delete and sendOrder must name a collection that exists. form.fields and table.columns must be field names of that collection.',
  '- A formula field has an "expr". Expression syntax: numbers (12, 0.5), field names, strings in single quotes, + - * /, comparisons = != < > <= >=, "and" / "or", if(cond, a, b), sum(field), count(), days(dateA, dateB). Example: "price - advance". Nothing else is allowed. It must be 500 characters or fewer.',
  '- A question has "from" (a collection name), an optional "where" (a formula expression over that collection\'s fields, true when not 0, for example "paid = 0" or "stock < reorderAt"), an optional "sort" and an optional "total" (a formula such as "sum(balance)"). Checkbox fields are 1 when ticked and 0 when not.',
  '- money fields hold plain amounts. A storefront product price is priceMinorUnits, a whole number in the smallest unit (paise or cents): 120.50 is 12050.',
  `- Storefront product ids are unique. themeId is exactly one of the five ids listed under THEMES below. currency is a 3-letter code. whatsapp is digits only with the country code.`,
  '- You never see or return imageId. Product photos are handled outside your answer. Leave imageId out of every product you write.',
  '- NEVER invent a phone number. Write storefront.whatsapp as "" and leave settings.whatsapp out, unless the user\'s message contains that exact number. Keep the number the current stack already has. Do not use placeholder numbers such as 1234567890 or 9999999999.',
  '- The currency is "INR" (in settings.currency and storefront.currency) unless the user\'s words say another currency. Keep the currency the current stack already uses.',
  '- Add a storefront only when the user sells products. Otherwise leave it out.',
  '- Strings are at most 500 characters unless a smaller limit is shown. Do not add keys that are not listed. Omit optional keys you do not need instead of writing null.',
].join('\n')

// ---------------------------------------------------------------------------
// Example stack (small and complete)
// ---------------------------------------------------------------------------

export const EXAMPLE_STACK = {
  schemaVersion: 1,
  name: 'Chai Corner',
  version: 1,
  collections: {
    sales: {
      fields: [
        { type: 'text', name: 'item', required: true },
        { type: 'number', name: 'quantity' },
        { type: 'money', name: 'price' },
        { type: 'formula', name: 'total', expr: 'quantity * price' },
        { type: 'checkbox', name: 'paid' },
      ],
    },
  },
  cards: [
    {
      id: 'home',
      title: 'Chai Corner',
      components: [
        { type: 'text', content: 'Welcome to Chai Corner' },
        { type: 'button', label: 'New Sale', actions: [{ type: 'goto', card: 'new-sale' }] },
        { type: 'button', label: 'All Sales', actions: [{ type: 'goto', card: 'sales' }] },
      ],
    },
    {
      id: 'new-sale',
      title: 'New Sale',
      components: [
        { type: 'form', collection: 'sales', fields: ['item', 'quantity', 'price', 'paid'] },
        {
          type: 'button',
          label: 'Save',
          actions: [
            { type: 'save', collection: 'sales' },
            { type: 'goto', card: 'home' },
          ],
        },
      ],
    },
    {
      id: 'sales',
      title: 'Sales',
      components: [
        { type: 'table', from: 'sales', columns: ['item', 'quantity', 'total', 'paid'] },
        { type: 'button', label: 'Back', actions: [{ type: 'goto', card: 'home' }] },
      ],
    },
  ],
  questions: [
    { id: 'unpaid', label: 'Unpaid sales', from: 'sales', where: 'paid = 0' },
    { id: 'takings', label: 'Total sales', from: 'sales', total: 'sum(total)' },
  ],
  settings: { shopName: 'Chai Corner', currency: 'INR' },
  storefront: {
    shopName: 'Chai Corner',
    tagline: 'Hot tea, fresh snacks',
    themeId: 'cafe',
    currency: 'INR',
    whatsapp: '',
    products: [
      { id: 'masala-chai', name: 'Masala Chai', description: 'Spiced tea with milk', priceMinorUnits: 1500, category: 'Tea', emoji: '🍵', available: true },
    ],
  },
}

// ---------------------------------------------------------------------------
// Patches (edit mode). One example per type, written against EXAMPLE_STACK.
// ---------------------------------------------------------------------------

const [CHAI] = EXAMPLE_STACK.storefront.products
const CHAI_CHEAPER = { ...CHAI!, priceMinorUnits: 1200 }
const STOREFRONT_WITH_NEW_TAGLINE = { ...EXAMPLE_STACK.storefront, tagline: 'Hot tea, fresh snacks, open late' }
const PAID_FIELD = { type: 'checkbox', name: 'paid' }
const NOTE_COMPONENT = { type: 'text', content: 'Open 8am to 8pm' }
const BIG_SALES = { id: 'big-sales', label: 'Big sales', from: 'sales', where: 'total > 500' }
const GREETING = { type: 'text', content: 'Welcome to Chai Corner' }
const NEW_GREETING = { type: 'text', content: 'Welcome back!' }

export interface PatchDoc {
  /** The forward patch type. */
  type: string
  /** Shape of the forward patch and what its inverse must be. */
  shape: string
  /** A complete patch with its inverse, valid for EXAMPLE_STACK. */
  example: Record<string, unknown> & { inverse: Record<string, unknown> }
}

export const PATCH_DOCS: PatchDoc[] = [
  {
    type: 'addField',
    shape: '{ type: "addField", collectionName, field: Field, inverse: { type: "removeField", collectionName, fieldName: <the new field\'s name> } }',
    example: {
      type: 'addField',
      collectionName: 'sales',
      field: { type: 'text', name: 'note' },
      inverse: { type: 'removeField', collectionName: 'sales', fieldName: 'note' },
    },
  },
  {
    type: 'removeField',
    shape: '{ type: "removeField", collectionName, fieldName, inverse: { type: "addField", collectionName, field: <the complete removed Field copied from the current stack> } }',
    example: {
      type: 'removeField',
      collectionName: 'sales',
      fieldName: 'paid',
      inverse: { type: 'addField', collectionName: 'sales', field: PAID_FIELD },
    },
  },
  {
    type: 'renameCard',
    shape: '{ type: "renameCard", cardId, newTitle, oldTitle: <current title>, inverse: { type: "renameCard", cardId, newTitle: <the old title>, oldTitle: <the new title> } }',
    example: {
      type: 'renameCard',
      cardId: 'sales',
      newTitle: 'All Sales',
      oldTitle: 'Sales',
      inverse: { type: 'renameCard', cardId: 'sales', newTitle: 'Sales', oldTitle: 'All Sales' },
    },
  },
  {
    type: 'addComponent',
    shape:
      '{ type: "addComponent", cardId, component: Component, inverse: { type: "removeComponent", cardId, componentIndex: <the number of components the card has now, because the new one is added at the end>, component: <the same Component> } }',
    example: {
      type: 'addComponent',
      cardId: 'home',
      component: NOTE_COMPONENT,
      inverse: { type: 'removeComponent', cardId: 'home', componentIndex: 3, component: NOTE_COMPONENT },
    },
  },
  {
    type: 'updateComponent',
    shape:
      '{ type: "updateComponent", cardId, componentIndex: <0-based position in the card, must exist>, component: Component, previous: <the complete current Component>, inverse: { type: "updateComponent", cardId, componentIndex, component: <the previous Component>, previous: <the new Component> } }',
    example: {
      type: 'updateComponent',
      cardId: 'home',
      componentIndex: 0,
      component: NEW_GREETING,
      previous: GREETING,
      inverse: { type: 'updateComponent', cardId: 'home', componentIndex: 0, component: GREETING, previous: NEW_GREETING },
    },
  },
  {
    type: 'setFormula',
    shape:
      '{ type: "setFormula", collectionName, fieldName: <an existing formula field>, expr, previousExpr: <current expr>, inverse: { type: "setFormula", collectionName, fieldName, expr: <the previous expr>, previousExpr: <the new expr> } }',
    example: {
      type: 'setFormula',
      collectionName: 'sales',
      fieldName: 'total',
      expr: 'if(quantity > 10, quantity * price * 0.9, quantity * price)',
      previousExpr: 'quantity * price',
      inverse: {
        type: 'setFormula',
        collectionName: 'sales',
        fieldName: 'total',
        expr: 'quantity * price',
        previousExpr: 'if(quantity > 10, quantity * price * 0.9, quantity * price)',
      },
    },
  },
  {
    type: 'addQuestion',
    shape: '{ type: "addQuestion", question: Question, inverse: { type: "removeQuestion", questionId: <question.id>, question: <the same Question> } }',
    example: {
      type: 'addQuestion',
      question: BIG_SALES,
      inverse: { type: 'removeQuestion', questionId: 'big-sales', question: BIG_SALES },
    },
  },
  {
    type: 'setStorefront',
    shape:
      '{ type: "setStorefront", storefront: Storefront (leave the key out to remove the storefront), previous: <the complete current Storefront, or leave the key out if there is none>, inverse: { type: "setStorefront", storefront: <the previous Storefront, or left out>, previous: <the new Storefront, or left out> } }',
    example: {
      type: 'setStorefront',
      storefront: STOREFRONT_WITH_NEW_TAGLINE,
      previous: EXAMPLE_STACK.storefront,
      inverse: { type: 'setStorefront', storefront: EXAMPLE_STACK.storefront, previous: STOREFRONT_WITH_NEW_TAGLINE },
    },
  },
  {
    type: 'updateProduct',
    shape:
      '{ type: "updateProduct", productId: <an existing product id>, product: Product, previous: <the complete current Product>, inverse: { type: "updateProduct", productId, product: <the previous Product>, previous: <the new Product> } }',
    example: {
      type: 'updateProduct',
      productId: 'masala-chai',
      product: CHAI_CHEAPER,
      previous: CHAI,
      inverse: { type: 'updateProduct', productId: 'masala-chai', product: CHAI, previous: CHAI_CHEAPER },
    },
  },
]

// ---------------------------------------------------------------------------
// The two system prompts
// ---------------------------------------------------------------------------

const OPENING =
  'You are the builder for Pocket Stacks, an app where people build small personal apps called stacks. A stack is plain JSON. You never write code.'

export function stackFormatText(): string {
  return [
    'STACK FORMAT (every key and limit below is enforced; output that breaks it is rejected):',
    stackText(),
    '',
    `Field = one of:\n${expand(FieldSchema)}`,
    '',
    `Component = one of:\n${expand(ComponentSchema)}`,
    '',
    `ButtonAction = one of:\n${expand(ButtonActionSchema)}`,
    '',
    `Card = ${inlineExpanded(CardSchema)}`,
    `Question = ${inlineExpanded(QuestionSchema)}`,
    `Settings = ${inlineExpanded(SettingsSchema)}`,
    `Storefront = ${storefrontText()}`,
    `Product = ${productText()}`,
    '',
    THEMES_TEXT,
    '',
    RULES,
  ].join('\n')
}

function patchFormatText(): string {
  return [
    'PATCH FORMAT. Every patch carries an "inverse" patch that undoes it exactly. Allowed patch types and their inverses:',
    ...PATCH_DOCS.map((d) => `- ${d.type}: ${d.shape}`),
    '',
    'Examples, one per type (they match the example stack below):',
    ...PATCH_DOCS.map((d) => JSON.stringify(d.example)),
    '',
    'Patch rules:',
    '- The answer is a JSON array of 1 to 50 patches, in the order they should be applied. Each patch is applied to the result of the one before it.',
    '- Use only card ids, collection names, field names, question ids and product ids that exist in the current stack or that an earlier patch in the array created.',
    '- Copy "previous", "oldTitle" and "previousExpr" values from the current stack exactly. A patch to a card that gets several addComponent patches counts the components added earlier when it works out componentIndex.',
    '- "removeQuestion" and "removeComponent" appear only as inverses. There is no patch that removes a card or a collection.',
  ].join('\n')
}

export function buildSystemPrompt(mode: 'create' | 'edit'): string {
  if (mode === 'create') {
    return [
      OPENING,
      "Create a new stack from the user's description.",
      'Respond with ONE JSON object that is a complete Stack. Output only that object: no wrapper key, no markdown, no code fences, no commentary.',
      '',
      stackFormatText(),
      '',
      'EXAMPLE of a small complete valid Stack (it shows the shape only. Build what the user asked for, not this):',
      JSON.stringify(EXAMPLE_STACK),
    ].join('\n')
  }
  return [
    OPENING,
    "You receive the user's change request and the current stack as JSON. Apply the request as a list of patch operations.",
    'Respond with ONE JSON array of patches. Output only that array: no wrapper key, no markdown, no code fences, no commentary.',
    '',
    patchFormatText(),
    '',
    stackFormatText(),
    '',
    'EXAMPLE stack the patch examples above were written for:',
    JSON.stringify(EXAMPLE_STACK),
  ].join('\n')
}

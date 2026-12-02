// Shared between the Lambda handler and the client (type-only; erased at build).
import type { Stack } from '../src/schema/stack.js'

export interface AIRequestBody {
  mode: 'create' | 'edit'
  message: string
  /** Required when mode === "edit", optional for "create". */
  stack?: Stack
  /** Repair attempt only: the invalid answer and the validation errors. */
  repair?: { previousOutput: string; errors: string[] }
}

export interface PatchWithInverse {
  type: string
  // ...all forward-patch fields for the given type
  [field: string]: unknown
  inverse: {
    type: string
    // ...all inverse-patch fields
    [field: string]: unknown
  }
}

export interface CreateResponse {
  result: Stack
}

export interface EditResponse {
  patches: PatchWithInverse[]
}

export type AIResponseBody = CreateResponse | EditResponse

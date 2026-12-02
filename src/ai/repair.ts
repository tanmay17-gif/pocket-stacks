/**
 * Pure helpers for the repair attempt. No imports from the app (no Dexie, no env), so the Lambda and the
 * try-model script can use them too. The previous model output and the validation errors go back to the model.
 */

export const MAX_REPAIR_ERRORS = 20
export const MAX_REPAIR_ERROR_LENGTH = 300
export const MAX_REPAIR_OUTPUT_LENGTH = 40_000

export interface RepairInfo {
  /** The JSON text of the answer that failed validation (cut at MAX_REPAIR_OUTPUT_LENGTH). */
  previousOutput: string
  /** Short lines such as `cards.0.components.2.type: Invalid input`. */
  errors: string[]
}

interface IssueLike {
  path: readonly PropertyKey[]
  message: string
}

/** One short line per validation issue, newest-first order kept, capped in count and length. */
export function summarizeIssues(issues: readonly IssueLike[]): string[] {
  return issues.slice(0, MAX_REPAIR_ERRORS).map((i) => {
    const path = i.path.length > 0 ? i.path.map(String).join('.') : '(top level)'
    return `${path}: ${i.message}`.slice(0, MAX_REPAIR_ERROR_LENGTH)
  })
}

export function buildRepairInfo(output: unknown, issues: readonly IssueLike[]): RepairInfo {
  let text: string
  try {
    text = JSON.stringify(output) ?? 'null'
  } catch {
    text = 'null'
  }
  return {
    previousOutput: text.slice(0, MAX_REPAIR_OUTPUT_LENGTH),
    errors: summarizeIssues(issues),
  }
}

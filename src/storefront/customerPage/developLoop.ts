/**
 * One shared requestAnimationFrame loop for every photo on the page (REQ-5.5).
 * A subscriber gets the frame time and returns true to keep running, false to stop.
 * The loop starts with the first subscriber and stops when none are left.
 */
export type FrameTask = (now: number) => boolean

const tasks = new Set<FrameTask>()
let frameId: number | undefined

function tick(now: number): void {
  frameId = undefined
  for (const task of [...tasks]) {
    let keep = false
    try {
      keep = task(now)
    } catch {
      keep = false
    }
    if (!keep) tasks.delete(task)
  }
  if (tasks.size > 0) frameId = requestAnimationFrame(tick)
}

/** Add a task to the shared loop. Returns a function that removes it. */
export function subscribeFrame(task: FrameTask): () => void {
  tasks.add(task)
  if (frameId === undefined) frameId = requestAnimationFrame(tick)
  return () => {
    tasks.delete(task)
    if (tasks.size === 0 && frameId !== undefined) {
      cancelAnimationFrame(frameId)
      frameId = undefined
    }
  }
}

/** True while the shared loop holds a pending frame. */
export function isLoopRunning(): boolean {
  return frameId !== undefined
}

/** Number of tasks on the loop. */
export function activeFrameTasks(): number {
  return tasks.size
}

/**
 * Animate a number from `from` to `to` over `durationMs` on the shared loop.
 * Calls `apply` each frame and `done` at the end. Returns a cancel function.
 */
export function animateValue(
  from: number,
  to: number,
  durationMs: number,
  apply: (value: number) => void,
  done?: () => void,
): () => void {
  let start: number | undefined
  return subscribeFrame((now) => {
    if (start === undefined) start = now
    const t = durationMs <= 0 ? 1 : Math.min(1, (now - start) / durationMs)
    apply(from + (to - from) * t)
    if (t >= 1) {
      done?.()
      return false
    }
    return true
  })
}

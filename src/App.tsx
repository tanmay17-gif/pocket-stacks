import { StackRenderer } from './engine/StackRenderer'
import { loadStack } from './schema/stack'
import tailorTracker from './stacks/tailor-tracker.json'

const stack = loadStack(tailorTracker)

export default function App() {
  return (
    <main className="dither min-h-full flex items-start justify-center p-4">
      <div className="w-full max-w-sm">
        <StackRenderer stack={stack} />
      </div>
    </main>
  )
}

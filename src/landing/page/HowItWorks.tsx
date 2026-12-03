import { HOW_STEPS, SECTION_IDS } from './content'

export function HowItWorks() {
  return (
    <section className="lp-section" aria-labelledby={SECTION_IDS.how}>
      <h2 id={SECTION_IDS.how} tabIndex={-1} className="lp-h2">
        How it works
      </h2>
      <ol className="lp-steps">
        {HOW_STEPS.map((step, i) => (
          <li key={step.title} className="lp-card">
            <span aria-hidden="true" className="lp-step-number">
              {i + 1}
            </span>
            <span className="lp-card__title">
              <span className="lp-visually-hidden">Step {i + 1}: </span>
              {step.title}
            </span>
            <span className="lp-card__text">{step.text}</span>
          </li>
        ))}
      </ol>
    </section>
  )
}

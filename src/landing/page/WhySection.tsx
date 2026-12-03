import { SECTION_IDS, WHY_ITEMS } from './content'

export function WhySection() {
  return (
    <section className="lp-section" aria-labelledby={SECTION_IDS.why}>
      <h2 id={SECTION_IDS.why} tabIndex={-1} className="lp-h2">
        What you get
      </h2>
      <ul className="lp-grid">
        {WHY_ITEMS.map((item) => (
          <li key={item.problem} className="lp-card">
            <span className="lp-card__title">{item.problem}</span>
            <span className="lp-card__text">
              {item.answer}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

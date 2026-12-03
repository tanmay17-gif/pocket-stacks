import { ALERTS_OPEN_APP_TEXT, PRIVACY_TEXT, SECTION_IDS } from './content'

export function PrivacySection() {
  return (
    <section className="lp-section lp-section--small" aria-labelledby={SECTION_IDS.privacy}>
      <h2 id={SECTION_IDS.privacy} tabIndex={-1} className="lp-h2">
        Your data stays yours
      </h2>
      <p className="lp-lead">{PRIVACY_TEXT}</p>
      <p className="lp-lead">{ALERTS_OPEN_APP_TEXT}</p>
    </section>
  )
}

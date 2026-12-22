import { useState } from 'react'
import { site } from '../data/site'
import { useApp } from '../lib/app'

export function Contact() {
  const { t } = useApp()
  const [copied, setCopied] = useState(false)
  const copy = () => {
    navigator.clipboard?.writeText(site.email).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    }).catch(() => {})
  }
  return (
    <section className="contact" id="contact" data-noprint>
      <div className="contact-top">
        <h2>{t.contactTitle}</h2>
        <p>{t.contactBody}</p>
      </div>
      <a className="contact-mail" href={'mailto:' + site.email}>{site.email}</a>
      <div className="contact-links">
        <button type="button" className="btn" onClick={copy} aria-live="polite">{copied ? t.copied : t.copyEmail}</button>
        {site.linkedin && <a href={site.linkedin}>LinkedIn</a>}
        {site.github && <a href={site.github}>GitHub</a>}
        {site.cv && <a href={site.cv}>CV (PDF)</a>}
      </div>
    </section>
  )
}

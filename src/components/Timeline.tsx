import type { CSSProperties } from 'react'
import { education, experience } from '../data/site'
import { useApp } from '../lib/app'
import { L } from '../lib/i18n'
import { useInView } from '../lib/useInView'

const THIS_YEAR = new Date().getFullYear()

/** Work and studies on one year grid, so what ran in parallel is visible. */
export function Timeline() {
  const { t, lang } = useApp()
  const [ref, seen] = useInView<HTMLDivElement>()
  const rows = [
    ...education.map((e) => ({ kind: 'study', name: L(e.name, lang), org: L(e.org, lang), when: L(e.when, lang), ...e.span })),
    ...experience.map((e) => ({ kind: 'work', name: L(e.role, lang), org: e.org, when: L(e.when, lang), ...e.span })),
  ].sort((a, b) => a.from - b.from || (a.to ?? Infinity) - (b.to ?? Infinity))
  const start = Math.min(...rows.map((r) => r.from))
  const end = Math.max(THIS_YEAR, ...rows.map((r) => r.to ?? 0))
  const years = Array.from({ length: end - start + 1 }, (_, i) => start + i)
  return (
    <div ref={ref} className={'timeline' + (seen ? ' in' : '')} style={{ '--years': years.length } as CSSProperties}>
      <div className="tl-key"><span className="work">{t.work}</span><span className="study">{t.study}</span></div>
      <div className="tl-years" aria-hidden="true">{years.map((y) => <span key={y}>{y}</span>)}</div>
      <ol>
        {rows.map((r, i) => (
          <li key={r.name + r.org} className={r.kind} style={{ '--from': r.from - start + 1, '--span': (r.to ?? THIS_YEAR) - r.from + 1, '--i': i } as CSSProperties}>
            <i className={r.to ? '' : 'open'} />
            <div><b>{r.name}</b><span>{r.org}</span><small>{r.when}</small></div>
          </li>
        ))}
      </ol>
    </div>
  )
}

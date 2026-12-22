import { useState } from 'react'
import { useApp } from '../lib/app'
import { useInView } from '../lib/useInView'

const W = 1000
const H = 380
/** Drawing only: these are not customer counts. */
const SITES = Array.from({ length: 10 }, (_, i) => 14 + i * ((H - 28) / 9))
const CONTRACTORS = Array.from({ length: 6 }, (_, i) => 24 + i * ((H - 48) / 5))
/** Which contractors each restaurant used to call. Only here to draw the tangle. */
const CALLS = [[3, 1], [0, 5], [4, 2], [1, 5], [0, 3], [5, 2], [1, 4], [0, 2], [3, 0], [4, 1]]

const curve = (x1: number, y1: number, x2: number, y2: number) => {
  const m = (x1 + x2) / 2
  return `M${x1} ${y1.toFixed(1)}C${m} ${y1.toFixed(1)} ${m} ${y2.toFixed(1)} ${x2} ${y2.toFixed(1)}`
}

/** EKMO: the crossing requests fade back, and everything goes through one place. */
export function NetworkFigure() {
  const { t } = useApp()
  const [ref, seen] = useInView<HTMLElement>()
  return (
    <figure ref={ref} className={'fig-net' + (seen ? ' in' : '')}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t.figNetwork}>
        <g className="tangle">
          {CALLS.flatMap((cs, i) => cs.map((c) => <path key={`${i}-${c}`} d={curve(20, SITES[i], W - 20, CONTRACTORS[c])} />))}
        </g>
        <g className="lines">
          {SITES.map((y, i) => <path key={i} d={curve(20, y, 470, H / 2 - 27 + i * 6)} />)}
        </g>
        <g className="lines out">
          {CONTRACTORS.map((y, i) => <path key={i} d={curve(530, H / 2 - 25 + i * 10, W - 20, y)} />)}
        </g>
        <g className="ends">
          {SITES.map((y) => <rect key={y} x={0} y={y - 10} width={20} height={20} />)}
          {CONTRACTORS.map((y) => <circle key={y} cx={W - 10} cy={y} r={10} />)}
        </g>
        <rect className="hub" x={470} y={H / 2 - 48} width={60} height={96} />
      </svg>
      <figcaption>
        <span>{t.figRestaurants}</span>
        <span>EKMO</span>
        <span>{t.figContractors}</span>
      </figcaption>
    </figure>
  )
}

/** Same example as in the Caravan article: `caravan app diff storefront`. */
const DIFF = [
  { field: 'Count', running: '2', git: '3' },
  { field: 'Meta.version', running: '5.1.2', git: '5.2.0' },
  { field: 'LOG_LEVEL', running: 'info', git: 'debug' },
]

/** Caravan: a diff you can sync, then break again. */
export function DiffFigure() {
  const { t } = useApp()
  const [synced, setSynced] = useState(false)
  return (
    <div className={'fig-diff' + (synced ? ' synced' : '')}>
      <div className="fig-diff-bar">
        <span>{t.figField}</span>
        <span className="state" aria-live="polite">{synced ? t.figIn : t.figOut}</span>
      </div>
      <table>
        <thead>
          <tr><th scope="col"><span className="vh">Field</span></th><th scope="col">{t.figRunning}</th><th scope="col">{t.figGit}</th></tr>
        </thead>
        <tbody>
          {DIFF.map((d) => (
            <tr key={d.field}>
              <th scope="row">{d.field}</th>
              <td className="running"><span className="roll"><span aria-hidden={synced}>{d.running}</span><span aria-hidden={!synced}>{d.git}</span></span></td>
              <td>{d.git}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <button type="button" className="btn" onClick={() => setSynced((s) => !s)}>{synced ? t.figDrift : t.figSync}</button>
    </div>
  )
}

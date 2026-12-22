import type { ReactNode } from 'react'
import { useApp } from '../lib/app'
import { fmtDate, L } from '../lib/i18n'
import type { Maturity, Post } from '../lib/posts'
import { Link } from './Link'

const DOT = { solid: 'solid', 'in-progress': 'progress', draft: '' } as const

export function Dot({ m, title }: { m: Maturity; title?: string }) {
  return <span className={'dot ' + DOT[m]} title={title} />
}

export function Mat({ m }: { m: Maturity }) {
  const { t } = useApp()
  return (
    <span className="mat" title={t.maturityHint[m]}>
      <Dot m={m} />
      {t.maturity[m]}
    </span>
  )
}

/** Oversized page title with the intro hung on the right half of the grid. */
export function PageHead({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="page-head">
      <h1>{title}</h1>
      {children && <p>{children}</p>}
    </header>
  )
}

export function PostRow({ post, short, showMat }: { post: Post; short?: boolean; showMat?: boolean }) {
  const { lang } = useApp()
  return (
    <Link to={`/writing/${post.slug}`} className="row">
      <span className="date">{fmtDate(post.date, lang, { year: !short })}</span>
      <span className="title">{post.title}</span>
      <span className="row-end">
        {post.topic && <span>{L(post.topic.name, lang)}</span>}
        {showMat && <Mat m={post.maturity} />}
      </span>
    </Link>
  )
}

export function Empty() {
  const { t } = useApp()
  return <div className="empty">{t.nothingYet}</div>
}

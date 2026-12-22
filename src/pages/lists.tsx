import { Fragment } from 'react'
import { Dot, Empty, PageHead, PostRow } from '../components/bits'
import { findTopic, topics } from '../data/site'
import { useApp } from '../lib/app'
import { fmtDate, L } from '../lib/i18n'
import { hubGroups, topicCount, useTitle } from '../lib/hub'
import { postsFor } from '../lib/posts'
import { Link } from '../components/Link'

export function Writing() {
  const { t, lang } = useApp()
  useTitle(t.nav.writing)
  const posts = postsFor(lang)
  const years = [...new Set(posts.map((p) => p.date.slice(0, 4)))]
  const [a, notesWord, b, topicWord, c] = t.writingIntro
  return (
    <main className="wrap">
      <PageHead title={t.nav.writing}>
        {a}<Link to="/notes">{notesWord}</Link>{b}<Link to="/topics">{topicWord}</Link>{c}
      </PageHead>
      {years.map((y) => (
        <section key={y} className="split">
          <h2>{y}</h2>
          <div>{posts.filter((p) => p.date.startsWith(y)).map((p) => <PostRow key={p.slug} post={p} short showMat />)}</div>
        </section>
      ))}
      {posts.length === 0 && <Empty />}
    </main>
  )
}

export function Topics() {
  const { t, lang } = useApp()
  useTitle(t.topics)
  return (
    <main className="wrap">
      <PageHead title={t.topics}>{t.topicsIntro}</PageHead>
      <div className="topic-index">
        {topics.map((tp) => {
          const n = topicCount(tp.slug, lang)
          return (
            <Link key={tp.slug} to={`/topics/${tp.slug}`} className={n ? '' : 'none'}>
              <span className="name">{L(tp.name, lang)}</span>
              <span className="blurb">{L(tp.blurb, lang)}</span>
              <span className="subs">{tp.subtopics.map((s) => L(s.name, lang)).join(', ')}</span>
              <span className="n">{n} {n === 1 ? t.entry : t.entries}</span>
            </Link>
          )
        })}
      </div>
    </main>
  )
}

export function TopicHub({ slug }: { slug: string }) {
  const { t, lang } = useApp()
  const topic = findTopic(slug)
  useTitle(topic ? L(topic.name, lang) : undefined)
  if (!topic) return null
  const groups = hubGroups(topic, t.other, lang)
  const all = groups.flatMap((g) => g.items)
  const nPosts = all.filter((i) => i.type === 'Post').length
  const latest = all.reduce((m, i) => (i.date > m ? i.date : m), '')
  return (
    <main className="wrap-sm hub">
      <div>
        <nav className="crumbs">
          <Link to="/">{t.nav.home}</Link><span>/</span><Link to="/topics">{t.topics}</Link><span>/</span><span className="here">{L(topic.name, lang)}</span>
        </nav>
        <h1 className="h1">{L(topic.name, lang)}</h1>
        <p className="lede">{L(topic.intro, lang)}</p>
        <div className="hub-meta">
          <span>{nPosts} {t.posts}</span>
          <span>{all.length - nPosts} {t.notesWord}</span>
          {latest && <span>{t.updated} {fmtDate(latest, lang)}</span>}
        </div>
        {groups.map((g) => (
          <section key={g.id} id={g.id} className="hub-group">
            <h2>{g.name}</h2>
            {g.desc && <p className="desc">{g.desc}</p>}
            {g.items.map((r) => (
              <Link key={r.key} to={r.to} className="hub-row">
                <Dot m={r.maturity} title={t.maturity[r.maturity]} />
                <span className="title">{r.title}</span>
                <span className="type">{r.type}</span>
                <span className="date">{fmtDate(r.date, lang)}</span>
              </Link>
            ))}
          </section>
        ))}
        {groups.length === 0 && <Empty />}
      </div>
      <aside className="side">
        <div className="label">{t.subtopics}</div>
        {groups.map((g) => (
          <a key={g.id} href={'#' + g.id} className="side-link" onClick={(e) => { e.preventDefault(); document.getElementById(g.id)?.scrollIntoView({ behavior: 'smooth' }) }}>
            <span>{g.name}</span>
            <span className="n">{g.items.length}</span>
          </a>
        ))}
        <div className="legend">
          {(['draft', 'in-progress', 'solid'] as const).map((m) => (
            <Fragment key={m}><span><Dot m={m} />{t.maturity[m]}</span></Fragment>
          ))}
        </div>
      </aside>
    </main>
  )
}

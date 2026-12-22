import { Fragment, type ReactNode } from 'react'
import { Contact } from '../components/Contact'
import { Drift } from '../components/Drift'
import { Link } from '../components/Link'
import { ProjectImage } from '../components/ProjectImage'
import { Timeline } from '../components/Timeline'
import { DiffFigure, NetworkFigure } from '../components/figures'
import { now, projects, site, skills, topics, type Project } from '../data/site'
import { useApp } from '../lib/app'
import { topicCount, useTitle } from '../lib/hub'
import { fmtDate, L } from '../lib/i18n'
import { postsFor } from '../lib/posts'

/** "Moussa Tayeb Nemiche" → the last name gets its own line. */
const names = site.name.split(' ')
const last = names.pop()!

function Hero() {
  const { t } = useApp()
  return (
    <section className="hero">
      <h1 aria-label={site.name}>
        {names.map((n) => <span key={n} className="given">{n} </span>)}
        <span className="family reconcile"><Drift>{last}</Drift></span>
      </h1>
      <p className="hero-intro">{t.tagline.split(/(?<=\.) /).map((s) => <span key={s}>{s} </span>)}</p>
      <div className="hero-foot">
        <a className="btn" href="#work">{t.seeWork}</a>
        <a className="btn line" href={'mailto:' + site.email}>{t.writeToMe}</a>
        <span className="hero-links">
          <span>{site.location}</span>
          {site.github && <a href={site.github}>GitHub</a>}
          {site.linkedin && <a href={site.linkedin}>LinkedIn</a>}
          {site.cv && <a href={site.cv}>CV (PDF)</a>}
        </span>
      </div>
    </section>
  )
}

function Meta({ p }: { p: Project }) {
  const { lang } = useApp()
  return (
    <ul className="work-meta">
      <li>{L(p.kind, lang)}</li>
      <li>{L(p.period, lang)}</li>
      <li>{L(p.status, lang)}</li>
      <li>{L(p.role, lang)}</li>
    </ul>
  )
}

function Name({ p, drift }: { p: Project; drift?: boolean }) {
  return <h3 className="work-name"><Link to={`/projects/${p.id}`} className="reconcile">{drift ? <Drift>{p.name}</Drift> : p.name}</Link></h3>
}

function ProjectLinks({ p }: { p: Project }) {
  const { t } = useApp()
  return (
    <p className="work-links">
      <Link to={`/projects/${p.id}`}>{t.details}</Link>
      {p.url && <a href={p.url}>{new URL(p.url).host}</a>}
      {p.repoUrl && <a href={p.repoUrl}>GitHub</a>}
    </p>
  )
}

/** Name and figure at full width, text underneath. */
function WideProject({ p }: { p: Project }) {
  const { lang } = useApp()
  return (
    <article className="work work-wide">
      <div className="work-top"><Name p={p} /><Meta p={p} /></div>
      {p.id === 'ekmo' && <NetworkFigure />}
      <div className="work-text">
        <p className="work-one">{L(p.one, lang)}</p>
        <div>
          <p>{L(p.builtShort, lang)}</p>
          <p className="work-stack">{p.stack.join(', ')}</p>
          <ProjectLinks p={p} />
        </div>
      </div>
    </article>
  )
}

/** The picture runs edge to edge; the name sits under it like a caption. */
function CoverProject({ p }: { p: Project }) {
  const { lang } = useApp()
  return (
    <article className="work work-cover">
      <Link to={`/projects/${p.id}`} className="cover-image" tabIndex={-1} aria-hidden="true"><ProjectImage p={p} /></Link>
      <div className="work-text">
        <div className="cover-name"><Name p={p} /><p className="work-one">{L(p.one, lang)}</p></div>
        <div>
          <Meta p={p} />
          <p>{L(p.builtShort, lang)}</p>
          <p className="work-stack">{p.stack.join(', ')}</p>
          <ProjectLinks p={p} />
        </div>
      </div>
    </article>
  )
}

/** Text on one side, the figure takes the larger share on the other. */
function SplitProject({ p, look }: { p: Project; look: string }) {
  const { lang } = useApp()
  return (
    <article className={'work work-split ' + look}>
      <div className="work-side">
        <Name p={p} drift={p.id === 'caravan'} />
        <p className="work-one">{L(p.one, lang)}</p>
        <p>{L(p.builtShort, lang)}</p>
        <p className="work-stack">{p.stack.join(', ')}</p>
        <ProjectLinks p={p} />
      </div>
      <div className="work-figure">
        <Meta p={p} />
        {p.id === 'caravan' ? <DiffFigure /> : <ProjectImage p={p} sizes="(max-width: 859px) 100vw, 58vw" />}
      </div>
    </article>
  )
}

/** Each project gets its own composition. One without an entry falls back to a plain split. */
const LOOKS: Record<string, (p: Project) => ReactNode> = {
  caravan: (p) => <SplitProject p={p} look="cobalt" />,
  margin: (p) => <CoverProject p={p} />,
  quorum: (p) => <SplitProject p={p} look="deep flip" />,
  ekmo: (p) => <WideProject p={p} />,
}

function Writing() {
  const { t, lang } = useApp()
  const [lead, ...rest] = postsFor(lang).slice(0, 6)
  const active = topics.filter((tp) => topicCount(tp.slug, lang) > 0)
  if (!lead) return null
  return (
    <section className="home-writing">
      <div className="sec-head"><h2>{t.latest}</h2><Link to="/writing">{t.allWriting}</Link></div>
      <div className="writing-grid">
        <Link to={`/writing/${lead.slug}`} className="lead">
          <span className="date">{fmtDate(lead.date, lang)}</span>
          <h3>{lead.title}</h3>
          <p>{lead.description}</p>
        </Link>
        <div className="rest">
          {rest.map((p) => (
            <Link key={p.slug} to={`/writing/${p.slug}`}>
              <span className="date">{fmtDate(p.date, lang)}</span>
              <h3>{p.title}</h3>
            </Link>
          ))}
        </div>
      </div>
      <div className="topic-line">
        <span>{t.topics}</span>
        {active.map((tp) => <Link key={tp.slug} to={`/topics/${tp.slug}`}>{L(tp.name, lang)}<sup>{topicCount(tp.slug, lang)}</sup></Link>)}
        <Link to="/topics" className="all">{t.allTopics}</Link>
      </div>
    </section>
  )
}

function AboutTeaser() {
  const { t, lang } = useApp()
  return (
    <section className="home-about">
      <h2>{t.about}</h2>
      {site.photo && <img src={site.photo} alt={site.name} width={400} height={400} loading="lazy" />}
      <p className="bio">{t.aboutBio}</p>
      <div className="now">
        <div className="now-head"><h3>{t.now}</h3><span>{t.updated} {fmtDate(site.nowUpdated, lang)}</span></div>
        <dl>
          {now.map((it) => <div key={it.k.en}><dt>{L(it.k, lang)}</dt><dd>{L(it.v, lang)}</dd></div>)}
        </dl>
      </div>
    </section>
  )
}

function Background() {
  const { t, lang } = useApp()
  return (
    <section className="home-bg">
      <div className="sec-head"><h2>{t.background}</h2><Link to="/about">{t.moreAbout}</Link></div>
      <Timeline />
      <div className="toolbox">
        <h3>{t.toolbox}</h3>
        <dl>{skills.map((s) => <div key={s.area.en}><dt>{L(s.area, lang)}</dt><dd>{s.items}</dd></div>)}</dl>
      </div>
    </section>
  )
}

export function Home() {
  const { t } = useApp()
  useTitle()
  return (
    <main className="home">
      <Hero />
      <section id="work" aria-label={t.projects}>
        {projects.map((p) => <Fragment key={p.id}>{LOOKS[p.id]?.(p) ?? <SplitProject p={p} look="" />}</Fragment>)}
        <Link to="/projects" className="work-all">{t.allProjects}</Link>
      </section>
      <Writing />
      <AboutTeaser />
      <Background />
      <Contact />
    </main>
  )
}

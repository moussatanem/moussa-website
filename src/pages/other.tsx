import type { ReactNode } from 'react'
import { commits } from 'virtual:git'
import { Contact } from '../components/Contact'
import { ProjectImage } from '../components/ProjectImage'
import { Drift } from '../components/Drift'
import { Empty, PageHead, PostRow } from '../components/bits'
import { DiffFigure, NetworkFigure } from '../components/figures'
import { certs, education, experience, findTopic, languages, notes, projects, site, skills, topics, uses, type Project as ProjectData } from '../data/site'
import { useApp } from '../lib/app'
import { useTitle } from '../lib/hub'
import { fmtDate, L } from '../lib/i18n'
import { postsFor } from '../lib/posts'
import { navigate, useLocation } from '../router'
import { Link } from '../components/Link'

export function Projects() {
  const { t, lang } = useApp()
  useTitle(t.nav.projects)
  return (
    <main className="wrap">
      <PageHead title={t.nav.projects}>{t.projectsIntro}</PageHead>
      {projects.map((p) => (
        <section key={p.id} className="proj">
          <h2><Link to={`/projects/${p.id}`}>{p.name}</Link></h2>
          <div className="proj-main">
            <p className="one">{L(p.one, lang)}</p>
            <div className="proj-cols">
              <div><h3>{t.problem}</h3><p>{L(p.problem, lang)}</p></div>
              <div><h3>{t.whatIBuilt}</h3><p>{L(p.builtShort, lang)}</p></div>
            </div>
            <Link to={`/projects/${p.id}`} className="more">{t.details}</Link>
          </div>
          <ul className="work-meta">
            <li>{L(p.kind, lang)}</li><li>{L(p.period, lang)}</li><li>{L(p.role, lang)}</li><li>{p.stack.join(', ')}</li>
          </ul>
        </section>
      ))}
    </main>
  )
}

const FIGURES: Record<string, () => ReactNode> = {
  ekmo: () => <div className="case-figure cobalt"><NetworkFigure /></div>,
  caravan: () => <div className="case-figure"><DiffFigure /></div>,
}

function CaseFigure({ p }: { p: ProjectData }) {
  if (FIGURES[p.id]) return FIGURES[p.id]()
  return p.image ? <div className={'case-figure ' + p.id}><ProjectImage p={p} /></div> : null
}

export function Project({ id }: { id: string }) {
  const { t, lang } = useApp()
  const p = projects.find((x) => x.id === id)
  useTitle(p?.name)
  if (!p) return null
  const writeups = postsFor(lang).filter((x) => p.posts.includes(x.slug))
  return (
    <main className="wrap-sm case">
      <nav className="crumbs">
        <Link to="/">{t.nav.home}</Link><span>/</span><Link to="/projects">{t.nav.projects}</Link><span>/</span><span className="here">{p.name}</span>
      </nav>
      <PageHead title={p.name}>{L(p.one, lang)}</PageHead>
      <dl className="facts">
        <div><dt>{t.role}</dt><dd>{L(p.role, lang)}</dd></div>
        <div><dt>{t.period}</dt><dd>{L(p.period, lang)}</dd></div>
        <div><dt>{t.status}</dt><dd>{L(p.status, lang)}</dd></div>
        <div><dt>{t.code}</dt><dd>{p.repoUrl ? <a href={p.repoUrl}>{L(p.repo, lang)}</a> : L(p.repo, lang)}</dd></div>
        {p.url && <div><dt>{t.site}</dt><dd><a href={p.url}>{new URL(p.url).host}</a></dd></div>}
      </dl>
      <CaseFigure p={p} />
      <section className="split"><h2>{t.problem}</h2><p className="big-text">{L(p.problem, lang)}</p></section>
      <section className="split"><h2>{t.whatIBuilt}</h2><ul className="ruled">{L(p.built, lang).map((b) => <li key={b}>{b}</li>)}</ul></section>
      <section className="split"><h2>{t.stack}</h2><p className="big-text">{p.stack.join(', ')}</p></section>
      {writeups.length > 0 && (
        <section className="split"><h2>{t.writeups}</h2><div>{writeups.map((w) => <PostRow key={w.slug} post={w} />)}</div></section>
      )}
    </main>
  )
}

export function Notes() {
  const { t, lang } = useApp()
  useTitle(t.nav.notes)
  const { query } = useLocation()
  const sel = findTopic(query.get('topic') ?? '')?.slug ?? 'all'
  const list = notes.filter((n) => sel === 'all' || n.topic === sel)
  const chips = [{ slug: 'all', name: t.all }, ...topics.filter((tp) => notes.some((n) => n.topic === tp.slug)).map((tp) => ({ slug: tp.slug, name: L(tp.name, lang) }))]
  const selName = findTopic(sel) ? L(findTopic(sel)!.name, lang) : undefined
  return (
    <main className="wrap">
      <PageHead title={t.nav.notes}>{t.notesIntro}</PageHead>
      <div className="chips">
        {chips.map((c) => (
          <button
            type="button"
            key={c.slug}
            className={'chip' + (sel === c.slug ? ' on' : '')}
            onClick={() => navigate(c.slug === 'all' ? '/notes' : `/notes?topic=${c.slug}`, { replace: true, keepScroll: true })}
          >
            {c.name}
          </button>
        ))}
      </div>
      <div className="count-bar">
        {list.length} {t.note}{list.length === 1 ? '' : 's'}{selName ? ` ${t.noteIn} ${selName}` : ''}
      </div>
      {list.length === 0 ? (
        <Empty />
      ) : list.map((n) => (
        <div className="note" key={n.date + n.title}>
          <span className="date">{fmtDate(n.date, lang, { year: false })}</span>
          <div className="body">
            <div className="title">{n.title}</div>
            <div className="cmd-line">{n.cmd}</div>
          </div>
          <span className="topic">{(() => { const tp = findTopic(n.topic); return tp ? L(tp.name, lang) : n.topic })()}</span>
        </div>
      ))}
    </main>
  )
}

export function About() {
  const { t, lang } = useApp()
  useTitle(t.nav.about)
  return (
    <>
      <main className="wrap about">
        <header className="about-head">
          <h1>{site.name}</h1>
          {site.photo && <img src={site.photo} alt={site.name} width={400} height={400} />}
          <div className="about-text">
            <p className="role">{L(site.role, lang)}<br />{site.location}</p>
            <p>{t.aboutBio}</p>
            <div className="about-links" data-noprint>
              {site.cv && <a className="btn" href={site.cv} download>{t.downloadCv}</a>}
              {site.github && <a href={site.github}>GitHub</a>}
              {site.linkedin && <a href={site.linkedin}>LinkedIn</a>}
              {site.email && <a href={'mailto:' + site.email}>Email</a>}
            </div>
          </div>
        </header>

        <section className="split">
          <h2>{t.experience}</h2>
          <div>
            {experience.map((e) => (
              <div className="cv-row" key={e.when.en + e.role.en + e.org}>
                <span className="when">{L(e.when, lang)}</span>
                <div><h3>{L(e.role, lang)}</h3><div className="org">{e.org}</div><p>{L(e.desc, lang)}</p></div>
              </div>
            ))}
          </div>
        </section>

        <section className="split">
          <h2>{t.education}</h2>
          <div>
            {education.map((e) => (
              <div className="cv-row" key={e.name.en}>
                <span className="when">{L(e.when, lang)}</span>
                <div><h3>{L(e.name, lang)}</h3><div className="org">{L(e.org, lang)}</div></div>
              </div>
            ))}
          </div>
        </section>

        {certs.length > 0 && (
          <section className="split">
            <h2>{t.certifications}</h2>
            <div>
              {certs.map((c) => (
                <div className="cv-row" key={c.name}>
                  <span className="when">{c.when}</span>
                  <div>
                    <h3>{c.name}</h3>
                    <span className="mat">
                      <span className={'dot ' + (c.status === 'Done' ? 'solid' : c.status === 'In progress' ? 'progress' : '')} />
                      {c.status}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        <section className="split">
          <h2>{t.skills}</h2>
          <dl className="pairs">{skills.map((s) => <div key={s.area.en}><dt>{L(s.area, lang)}</dt><dd>{s.items}</dd></div>)}</dl>
        </section>

        <section className="split">
          <h2>{t.languages}</h2>
          <dl className="pairs">{languages.map((l) => <div key={l.name.en}><dt>{L(l.name, lang)}</dt><dd>{L(l.level, lang)}</dd></div>)}</dl>
        </section>
      </main>
      <Contact />
    </>
  )
}

export function Uses() {
  const { t, lang } = useApp()
  useTitle('/uses')
  return (
    <main className="wrap">
      <PageHead title="/uses">{t.usesIntro}</PageHead>
      {uses.length === 0 && <Empty />}
      {uses.map((g) => (
        <section key={g.name.en} className="split">
          <h2>{L(g.name, lang)}</h2>
          <dl className="pairs">{g.items.map((i) => <div key={i.k.en}><dt>{L(i.k, lang)}</dt><dd>{L(i.v, lang)}</dd></div>)}</dl>
        </section>
      ))}
    </main>
  )
}

export function Log() {
  const { t, lang } = useApp()
  useTitle('git log')
  return (
    <main className="wrap">
      <PageHead title="git log">{t.logIntro}</PageHead>
      <div className="log-cmd">
        $ git log --oneline --shortstat {site.branch}
      </div>
      {commits.map((c) => {
        const m = /^(\w+(?:\([^)]*\))?!?:)\s*(.*)$/.exec(c.subject)
        return (
          <div className="log-row" key={c.hash}>
            <span className="h">{c.short}</span>
            <span className="m">{m ? <><span className="t">{m[1]}</span> {m[2]}</> : c.subject}</span>
            <span className="add">+{c.add}</span>
            <span className="del">−{c.del}</span>
            <span className="d">{fmtDate(c.date.slice(0, 10), lang, { year: false })}</span>
          </div>
        )
      })}
      <div className="log-end">{commits.length ? '(END)' : t.logEmpty}</div>
    </main>
  )
}

export function NotFound() {
  const { t } = useApp()
  useTitle(t.notFound)
  return (
    <main className="wrap lost">
      <span className="code-404 reconcile"><Drift>404</Drift></span>
      <h1>{t.notFound}</h1>
      <p>{t.notFoundBody}</p>
      <p><Link to="/" className="btn">{t.goHome}</Link></p>
    </main>
  )
}

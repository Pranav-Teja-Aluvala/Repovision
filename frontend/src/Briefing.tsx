import { ReaderDialog } from './SourceReader'
import { Rehearsal } from './Rehearsal'
import { GitHubActivity, type ReviewCommit } from './GitHubActivity'
import { Orbit } from './Orbit'
import { useMemo, useState, type ReactNode } from 'react'
import { ArrowRight, ArrowUpRight, BookOpen, Boxes, ChevronRight, CircleAlert, GitCompare, FileCode2, GitBranch, Github, GraduationCap, Network, Sparkles, Terminal } from 'lucide-react'
import { api, type AIBrief, type Briefing, type Evidence, type Node, type Repository } from './model'

type Shared = {
  repo: Repository
  briefing?: Briefing
  error: string
  generated?: AIBrief
  openAI: () => void
  openSource: (value: Evidence) => void
}

function Reference({ value, openSource, label }: { value: Evidence; openSource: Shared['openSource']; label?: string }) {
  return <button className="source-link" onClick={() => openSource(value)} title={value.path + ':' + value.line}>
    <FileCode2 size={15} aria-hidden="true" /><span>{label || value.path + ':' + value.line}</span><ArrowUpRight size={14} aria-hidden="true" />
  </button>
}

function Section({ title, children, action, className = '' }: { title: string; children: ReactNode; action?: ReactNode; className?: string }) {
  return <section className={'brief-section ' + className}><div className="section-title"><h2>{title}</h2>{action}</div>{children}</section>
}

function Status({ error }: { error: string }) {
  return <div className="brief-status" role={error ? 'alert' : 'status'}>
    {error ? <><CircleAlert size={19} /> {error}</> : 'Reading the repository’s documentation and source…'}
  </div>
}

function distinctPaths(items: Evidence[]) {
  return [...new Map(items.map(item => [item.path + ':' + item.line, item])).values()]
}

function readingPath(repo: Repository, briefing?: Briefing) {
  const nodes = new Map(repo.nodes.map(n => [n.id, n]))
  const calls = new Map<string, Node[]>()
  for (const edge of repo.edges) {
    const target = nodes.get(edge.target)
    if (edge.kind !== 'calls' || !target?.line || target.kind === 'external') continue
    if (!calls.has(edge.source)) calls.set(edge.source, [])
    calls.get(edge.source)!.push(target)
  }
  const first = briefing?.highlights[0]
  const entry = first?.source.node && nodes.get(first.source.node)
  const handler = entry && entry.kind === 'endpoint'
    ? nodes.get(repo.edges.find(e => e.kind === 'exposes' && e.target === entry.id)?.source ?? '')
    : entry
  const route: Node[] = []
  let current = handler || undefined
  while (current && route.length < 4 && !['file', 'config'].includes(current.kind)) {
    route.push(current)
    current = calls.get(current.id)?.filter(n => !route.includes(n))
      .sort((a,b) => (calls.get(b.id)?.length ?? 0) - (calls.get(a.id)?.length ?? 0))[0]
  }
  if (route.length > 1) return { linked: true, items: route.map((n, i) => ({
    name: i === 0 && entry && entry.kind === 'endpoint' ? entry.name + ' · ' + n.name : n.name,
    description: n.summary || (i === 0 ? 'Start inside this definition.' : 'Called by ' + route[i-1].name + '.'),
    source: { path: n.path, line: n.line || 1 },
  })) }
  return { linked: false, items: briefing?.highlights ?? [] }
}

export function Overview({ repo, briefing, error, generated, openAI, openSource, openGraph, compareOriginal, review, inspect }: Shared & {
  openGraph: () => void; compareOriginal: (original?: string) => void; review: ReviewCommit; inspect: (file: Node) => void
}) {
  const [reading, setReading] = useState<Evidence>()
  const path = useMemo(() => readingPath(repo, briefing), [repo, briefing])
  const github = repo.repository.origin.startsWith('https://github.com/')
  const owner = github ? repo.repository.origin.split('/')[3] : ''
  const languages = Object.keys(briefing?.languages ?? {})
  const topics = { purpose: 'Project purpose', workflow: 'How it works', tradeoffs: 'Engineering choices' } as const
  return <main className="reading-view" aria-labelledby="overview-title">
    <div className="reading-content">
      <div className="repo-hero">
        <div className="repo-identity">
          <div className="repo-emblem"><Boxes size={30} strokeWidth={1.65} aria-hidden="true"/></div>
          <div className="repo-meta">{github ? <Github size={16}/> : <BookOpen size={16}/>} {repo.id === 'sample' ? 'Sample repository' : github ? 'GitHub repository' : 'Local repository'} <span className="repo-meta-divider"/> <GitBranch size={15}/> <span>{repo.repository.ref}</span></div>
        </div>
        <h1 id="overview-title">{owner && <span className="repo-owner">{owner} /</span>}{repo.repository.name}</h1>
        {briefing?.intro[0] && <p className="repo-purpose">{briefing.intro[0].text.split(/(?<=[.!?])\s/)[0]}</p>}
        <p className="repo-numbers">{repo.stats.files.toLocaleString()} files <span>·</span> {repo.stats.lines.toLocaleString()} lines <span>·</span> {repo.stats.relationships.toLocaleString()} connections</p>
        <div className="hero-actions">
          {path.items.length > 0 && <button className="button primary" onClick={() => setReading(path.items[0].source)}><BookOpen size={17}/> Start reading</button>}
          <button className="button secondary" onClick={openGraph}>Explore code <ArrowRight size={16}/></button>
          {github && <a className="inline-link" href={repo.repository.origin} target="_blank" rel="noreferrer">View on GitHub <ArrowUpRight size={15}/></a>}
        </div>
        <Orbit repo={repo} variant="overview" select={inspect}/>
      </div>
      {reading && <ReaderDialog whole route={path.linked ? path.items : undefined} initial={reading} repoId={repo.id} close={() => setReading(undefined)}/>}
      {path.items.length > 0 && <Section title={path.linked ? 'Follow one feature' : 'Where to start'} className="reading-path"
        action={<span className="brief-footnote">{path.linked ? 'Inferred call path' : 'Suggested starting points'}</span>}>
        <div className="start-list">{path.items.map((item, index) => <button className="start-row"
          key={item.source.path + item.source.line + index} onClick={() => setReading(item.source)}>
          <span className="start-icon">{index + 1}</span>
          <span className="start-name"><strong>{item.name}</strong><small>{item.source.path}:{item.source.line}</small></span>
          <span className="start-description">{item.description}</span><ChevronRight size={17}/>
        </button>)}</div>
      </Section>}
      {repo.id !== 'sample' && <button className="original-link" onClick={() => compareOriginal()}>
        <GitCompare size={18}/><strong>Working from a copy?</strong> Compare with the original <ArrowRight size={16}/>
      </button>}
      {generated && generated.paragraphs.length > 0 && <Section title="AI briefing" className="ai-brief-block"
        action={<span className="brief-footnote">Generated with {generated.model}</span>}>
        <div className="ai-paragraphs">{Object.entries(topics).flatMap(([topic, label]) => {
          const item = generated.paragraphs.find(paragraph => paragraph.topic === topic)
          return item ? [<article key={topic}>
            <h3>{label}</h3><p>{item.text}</p>
            <div className="question-sources">{item.sources.map(value => <Reference key={value.path + ':' + value.line} value={value} openSource={openSource}/>)}</div>
          </article>] : []
        })}</div>
      </Section>}
      {!briefing ? <Status error={error}/> : <div className="brief-grid">
        <Section title="What it does" action={briefing.readme?.raw_url ? <a className="inline-link" href={briefing.readme.raw_url} target="_blank" rel="noreferrer">Raw README <ArrowUpRight size={15}/></a> : undefined}>
          {briefing.intro.length ? <>
            <div className="brief-prose">{briefing.intro.map(paragraph => <p key={paragraph.source.line}>{paragraph.text}</p>)}</div>
            <Reference value={briefing.intro[0].source} openSource={openSource} label={briefing.intro[0].source.path}/>
          </> : <p className="brief-muted">The indexed files don’t include a clear project description. Start with the files below to see what the repository contains.</p>}
          {!briefing.intro.length && briefing.readme && <Reference value={briefing.readme.source} openSource={openSource} label={briefing.readme.source.path}/>}
        </Section>
        <Section title="At a glance" className="brief-facts">
          {languages.length > 0 && <p className="language-line"><span className="language-dot"/>{languages.slice(0, 4).join(' · ')}</p>}
          <dl><div><dt>Indexed files</dt><dd>{repo.stats.files.toLocaleString()}</dd></div>
            {repo.stats.python_files > 0 && <div><dt>Python symbols</dt><dd>{repo.stats.symbols.toLocaleString()}</dd></div>}
            {briefing.endpoints > 0 && <div><dt>Detected API routes</dt><dd>{briefing.endpoints.toLocaleString()}</dd></div>}
            {briefing.tests > 0 && <div><dt>Test files found</dt><dd>{briefing.tests.toLocaleString()}</dd></div>}
          </dl>
          {languages.some(language => language !== 'Python') && <p className="brief-footnote">Files are available in the explorer. Call and dependency analysis supports Python.</p>}
        </Section>

        {!!briefing.commands.length && <Section title="Run it locally" className="brief-wide">
          <p className="brief-muted">Commands documented in the README.</p>
          <div className="command-list">{briefing.commands.map(command => <div key={command.source.line}><Terminal size={17}/><code>{command.text}</code><Reference value={command.source} openSource={openSource} label={'Line ' + command.source.line}/></div>)}</div>
        </Section>}
      </div>}
      {github && <GitHubActivity repo={repo} review={review} compareOriginal={compareOriginal}/>}
      {!generated?.paragraphs.length && <button className="inline-link optional-brief" onClick={openAI}><Sparkles size={16}/> Generate AI brief</button>}
    </div>
  </main>
}

export function Interview({ repo, briefing, error, generated, openAI, openSource, openGraph, openOverview, reviewPractice, clearReviewPractice }: Shared & {
  openGraph: () => void; openOverview: () => void;
  reviewPractice?: { name: string; revision: string; dependents: number }; clearReviewPractice: () => void
}) {
  const [rehearse, setRehearse] = useState(Boolean(reviewPractice))
  const changeQuestion = reviewPractice ? {
    question: 'Walk me through the change to ' + reviewPractice.name + '. What could it affect, and how would you test it?',
    answer: 'The comparison found ' + reviewPractice.dependents + ' potential dependents in ' + reviewPractice.revision + '. Explain one observed behavior change, name a caller or entry point to check, and describe a regression test with its expected result.',
    followup: 'How would you check a call path that static analysis could not resolve?',
    sources: [],
  } : undefined
  const [copy, setCopy] = useState('')
  const [expanded, setExpanded] = useState<Set<number>>(() => new Set([0]))
  const generatedQuestions = generated?.questions ?? []
  const generatedLabels = new Set(generatedQuestions.map(item => item.question.toLowerCase()))
  const questions = [...generatedQuestions, ...(briefing?.questions ?? []).filter(item => !generatedLabels.has(item.question.toLowerCase()))]

  async function copyNotes() {
    if (!questions.length) return
    try {
      await navigator.clipboard.writeText(questions.map(item => [
        item.question, item.answer, item.followup,
        'Source: ' + distinctPaths(item.sources).map(value => value.path + ':' + value.line).join(', '),
      ].join('\n')).join('\n\n'))
      setCopy('Copied')
    } catch {
      setCopy('Clipboard unavailable')
    }
  }

  return <main className="reading-view" aria-labelledby="interview-title">
    <div className="reading-content interview-content">
      <div className="interview-hero">
        <div className="repo-emblem interview-emblem"><GraduationCap size={30} strokeWidth={1.65}/></div>
        <h1 id="interview-title">Interview prep</h1>
        <p>Practice explaining {repo.repository.name} with answers you can check against the repository.</p>
        <div className="hero-actions">
          {!rehearse && <button className="button primary" disabled={!questions.length} onClick={() => setRehearse(true)}>Start rehearsal</button>}
          <button className="button secondary" disabled={!questions.length} onClick={copyNotes}>{copy === 'Copied' ? 'Notes copied' : 'Copy practice notes'}</button>
          <button className="button secondary" onClick={openAI}><Sparkles size={17}/> Generate with AI</button>
          <button className="inline-link" onClick={openOverview}><BookOpen size={17}/> Repository overview</button>
          <span role="status" className="brief-muted">{copy === 'Clipboard unavailable' ? 'Could not copy. You can select the notes below.' : ''}</span>
        </div>
      </div>
{rehearse ? <Rehearsal questions={questions} repoId={repo.id} initialQuestion={changeQuestion} close={() => {
        setRehearse(false)
        clearReviewPractice()
      }}/> : !briefing ? <Status error={error}/> : <>
        <Section title="Practice questions" className="question-section" action={generatedQuestions.length > 0 ? <span className="brief-footnote">Includes answers from {generated?.model}</span> : undefined}>
          {questions.length ? <div className="question-list">{questions.map((item, index) => {
            const open = expanded.has(index)
            return <article className="question" key={item.question}>
              <h3><button aria-expanded={open} aria-controls={'answer-' + index} onClick={() => setExpanded(current => {
                const next = new Set(current)
                if (next.has(index)) next.delete(index)
                else next.add(index)
                return next
              })}>{item.question}<ChevronRight className={open ? 'expanded' : ''} size={21}/></button></h3>
              <div id={'answer-' + index} className="question-answer" hidden={!open}>
                <p>{item.answer}</p><p className="practice-tip"><strong>In your own words.</strong> {item.followup}</p>
                <div className="question-sources">{distinctPaths(item.sources).map(value => <Reference key={value.path + ':' + value.line} value={value} openSource={openSource}/>)}</div>
              </div>
            </article>
          })}</div> : <p className="brief-muted">There isn’t enough documented or indexed behavior to draft a source-backed answer for this repository.</p>}
        </Section>
        <div className="interview-next"><Network size={20}/><span>Follow a source path before you explain it.</span><button className="inline-link" onClick={openGraph}>Open the code map <ArrowRight size={16}/></button></div>
      </>}
    </div>
  </main>
}

export function getBriefing(id: string) {
  return api<Briefing>('/repositories/' + id + '/briefing')
}

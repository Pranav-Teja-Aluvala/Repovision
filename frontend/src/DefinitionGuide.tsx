import { ArrowUpRight } from 'lucide-react'

export type Location = { line: number; path: string }
export type Outline = { line: number; end: number; name: string; kind: string }
type Step = { line: number; text: string }
type Link = Location & { name: string; status: string; summary?: string }
export type Definition = Outline & {
  summary: string; inputs: string; output: string
  steps: Step[]; outcomes: Step[]; callers: Link[]; calls: Link[]
}

export function DefinitionGuide({ guide, line, jump, follow }: {
  guide: Definition; line: number; jump: (line: number) => void; follow: (link: Location) => void
}) {
  const isClass = guide.kind === 'class'
  const steps = (title: string, list: Step[]) => list.length > 0 && <>
    <h3>{title}</h3>
    {list.map((item, i) => <button className="guide-step" key={i} onClick={() => jump(item.line)}
      aria-current={item.line === line ? 'location' : undefined}>
      <code>L{item.line}</code><span>{item.text}</span>
    </button>)}
  </>
  const links = (title: string, list: Link[]) => list.length > 0 && <>
    <h3>{title}</h3>
    {list.map((link, i) => <button key={i} className="guide-link" onClick={() => follow(link)}>
      <strong>{link.name} <ArrowUpRight size={15}/></strong>
      {link.summary && <span>{link.summary}</span>}
      <code>{link.path}:{link.line} · {link.status}</code>
    </button>)}
  </>
  return <div className="line-detail definition-guide">
    <small>{guide.kind} · Lines {guide.line}–{guide.end}</small>
    <h2>{guide.name}</h2>
    {guide.summary ? <p>{guide.summary}</p> : <p className="guide-summary">{
      isClass ? 'Groups the definitions below' + (guide.inputs ? ' and extends ' + guide.inputs : '') + '.'
        : [guide.calls.length ? 'Calls ' + guide.calls.slice(0,3).map(c => c.name).join(', ') + '.' : '',
          guide.outcomes.find(o => o.text.startsWith('Returns '))?.text ||
            (guide.output ? 'Declares a result of type ' + guide.output + '.' : '')].filter(Boolean).join(' ')
    }</p>}
    <dl>
      {(!isClass || guide.inputs) && <div><dt>{isClass ? 'Extends' : 'Inputs'}</dt><dd>{guide.inputs || 'No parameters'}</dd></div>}
      {guide.output && <div><dt>Declared result</dt><dd>{guide.output}</dd></div>}
    </dl>
    {steps(isClass ? 'Inside this class' : 'How it works', guide.steps)}
    {steps('Results and errors', guide.outcomes)}
    {links('Calls from here', guide.calls)}
    {links('Called from', guide.callers)}
    <small className="guide-foot">Selected steps from the source. Branches can take different paths. Select a step to see its code.</small>
  </div>
}

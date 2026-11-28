import { useEffect, useState, type FormEvent } from 'react'
import { ArrowRight, ArrowUpRight, BookOpen, CircleAlert, GraduationCap, LoaderCircle, MessageCircle, Sparkles } from 'lucide-react'
import { Investigation } from './AnalysisViews'
import { api, type AIBrief, type Answer, type Briefing, type CloudProvider, type Evidence, type PracticeQuestion, type Repository } from './model'

type Mode = CloudProvider | 'chatgpt' | 'local' | 'huggingface'
type LocalStatus = { ready: boolean; download_bytes: number; model: string }
type ProviderStatus = { configured: boolean; model: string }
const providers = {
  gemini: { name: 'Gemini', url: 'https://aistudio.google.com/apikey', note: 'Gemini has a free tier with quota limits. Excerpts are sent to Google and free-tier data may be used to improve its products.' },
  openai: { name: 'OpenAI', url: 'https://platform.openai.com/api-keys', note: 'Selected excerpts are sent to OpenAI and use API billing.' },
}
type Prompt = { prompt: string; files: number }
type Props = {
  repo: Repository; selected: string; briefing?: Briefing; generated?: AIBrief
  providerKeys: Record<CloudProvider, string>; setProviderKey: (provider: CloudProvider, key: string) => void
  onBrief: (value: AIBrief) => void; openSource: (value: Evidence) => void
  openOverview: () => void; openInterview: () => void
}

export function AIWorkspace({ repo, selected, briefing, generated, providerKeys, setProviderKey, onBrief, openSource, openOverview, openInterview }: Props) {
  const [source, setSource] = useState<Mode>('huggingface')
  const [localStatus, setLocalStatus] = useState<LocalStatus>()
  const [morePresets, setMorePresets] = useState(false)
  const [providerStatus, setProviderStatus] = useState<Partial<Record<CloudProvider, ProviderStatus>>>({})
  const [statusError, setStatusError] = useState('')
  const [statusAttempt, setStatusAttempt] = useState(0)
  const [busy, setBusy] = useState<'brief' | 'question' | 'prompt' | 'import' | 'models'>()
  const [error, setError] = useState('')
  const [questionError, setQuestionError] = useState('')
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState<Answer>()
  const [answeredQuestion, setAnsweredQuestion] = useState('')
  const [prompt, setPrompt] = useState<Prompt>()
  const [reply, setReply] = useState('')
  const [copied, setCopied] = useState(false)
  const base = '/repositories/' + repo.id + '/ai/'
  const cloud = source === 'gemini' || source === 'openai' ? source : undefined
  const activeProvider = cloud ? providers[cloud] : undefined
  const status = cloud ? providerStatus[cloud] : undefined
  const apiKey = cloud ? providerKeys[cloud] : ''
  const useLocalModels = source === 'huggingface'
  const connected = Boolean(status?.configured || apiKey.trim())
  const canAsk = useLocalModels ? Boolean(localStatus?.ready) : connected
  const presets = briefing?.questions ?? []
  const shownPresets = morePresets ? presets : presets.slice(0, 8)

  useEffect(() => {
    setStatusError('')
    if (!cloud && !useLocalModels) return
    const request = new AbortController()
    const check = cloud
      ? api<ProviderStatus>('/ai/provider?source=' + cloud, undefined, request.signal).then(value => {
        if (!request.signal.aborted) setProviderStatus(previous => ({ ...previous, [cloud]: value }))
      })
      : api<LocalStatus>('/ai/local-models', undefined, request.signal).then(value => {
        if (!request.signal.aborted) setLocalStatus(value)
      })
    check.catch(error => { if (!request.signal.aborted) setStatusError(error.message) })
    return () => request.abort()
  }, [cloud, useLocalModels, statusAttempt])

  async function installModels() {
    setError('')
    setBusy('models')
    try { setLocalStatus(await api<LocalStatus>('/ai/local-models', {})) }
    catch (error) { setError(error instanceof Error ? error.message : 'Could not download the models.') }
    finally { setBusy(undefined) }
  }

  async function generate(action: 'brief' | 'question', event?: FormEvent) {
    event?.preventDefault()
    if (action === 'brief' ? (!cloud || !connected) : !canAsk) return
    setError('')
    setBusy(action)
    if (action === 'question') { setQuestionError(''); setAnswer(undefined); setAnsweredQuestion(question.trim()) }
    const credentials = { provider: cloud, api_key: apiKey.trim() || null }
    try {
      if (action === 'brief') onBrief(await api<AIBrief>(base + 'brief', credentials))
      else if (useLocalModels) setAnswer(await api<Answer>(base + 'local-ask', { question: question.trim() }))
      else setAnswer(await api<Answer>(base + 'ask', { ...credentials, question: question.trim() }))
    } catch (error) {
      const message = error instanceof Error ? error.message : 'The model could not answer.'
      if (action === 'question') setQuestionError(message)
      else setError(message)
    } finally { setBusy(undefined) }
  }

  function showPreset(item: PracticeQuestion) {
    setQuestion(item.question)
    setAnsweredQuestion(item.question)
    setQuestionError('')
    setAnswer({
      answer: item.answer + (item.followup ? '\n\n' + item.followup : ''),
      citations: Object.fromEntries(item.sources.map((value, index) => ['E' + (index + 1), value])),
      events: [],
      model: 'Repository sources',
    })
  }

  async function prepare() {
    setError('')
    setBusy('prompt')
    try { setPrompt(await api<Prompt>(base + 'prompt')) }
    catch (error) { setError(error instanceof Error ? error.message : 'Could not prepare a prompt.') }
    finally { setBusy(undefined) }
  }

  async function copyPrompt() {
    if (!prompt) return
    setError('')
    try { await navigator.clipboard.writeText(prompt.prompt); setCopied(true) }
    catch { setError('Select and copy the prompt from the text box.') }
  }

  async function importReply(event: FormEvent) {
    event.preventDefault()
    setError('')
    setBusy('import')
    try { onBrief(await api<AIBrief>(base + 'import', { response: reply.trim() })) }
    catch (error) { setError(error instanceof Error ? error.message : 'Could not read the ChatGPT reply.') }
    finally { setBusy(undefined) }
  }

  return <main className="reading-view ask-page">
    <div className="reading-content interview-content">
      <div className="interview-hero"><div className="repo-emblem"><MessageCircle size={29}/></div><h1>Ask a question</h1><p>Use {repo.repository.name}’s README and source to draft a brief, prepare for interviews, or answer a specific question.</p></div>

      <section className="brief-section ai-section">
        <div className="section-title"><h2>Choose an AI source</h2></div>
        <div className="provider-options" aria-label="AI source">
          {([['huggingface', 'Hugging Face'], ['gemini', 'Gemini'], ['openai', 'OpenAI API'], ['chatgpt', 'ChatGPT app'], ['local', 'Ollama']] as const).map(([value, name]) =>
            <button key={value} className={source === value ? 'active' : ''} aria-pressed={source === value} disabled={Boolean(busy)} onClick={() => { setSource(value); setError(''); setQuestionError('') }}>{name}</button>)}
        </div>

        {useLocalModels && <>
          <div className="local-model-info">
            <div><strong>MiniLM</strong><p>Finds relevant repository passages.</p></div>
            <div><strong>TinyRoBERTa</strong><p>Extracts an answer and links to the original line.</p></div>
          </div>
          <p className="ai-note">Questions and code stay on this computer. The pretrained models run offline after their first download.</p>
          {localStatus?.ready
            ? <p className="local-model-ready" role="status">Both models are ready</p>
            : !statusError && <button className="button primary" disabled={Boolean(busy) || !localStatus} onClick={installModels}>
              {busy === 'models' ? <LoaderCircle size={17} className="spin"/> : <ArrowRight size={17}/>}
              {busy === 'models' ? 'Downloading and loading models…'
                : localStatus ? 'Download models (' + Math.round(localStatus.download_bytes / 1_000_000) + ' MB)' : 'Checking models…'}
            </button>}
        </>}
        {cloud && activeProvider && <>
          <label className="ai-label" htmlFor="cloud-key">{activeProvider.name} API key {status?.configured && <small>Server key available</small>}</label>
          <div className="ai-key-row"><input id="cloud-key" type="password" autoComplete="off" spellCheck={false} maxLength={512} placeholder={status?.configured ? 'Using the server’s key' : 'Enter an API key'} value={apiKey} disabled={Boolean(busy)} onChange={event => setProviderKey(cloud, event.target.value)}/>
            {apiKey && <button className="button secondary" disabled={Boolean(busy)} onClick={() => setProviderKey(cloud, '')}>Clear key</button>}
          </div>
          <p className="ai-note">A key entered here lasts until you reload. {activeProvider.note}</p>
          {!connected && <a className="inline-link" href={activeProvider.url} target="_blank" rel="noreferrer">Get an API key <ArrowUpRight size={15}/></a>}
          <div className="ai-generate-row"><button className="button primary" disabled={!connected || Boolean(busy)} onClick={() => generate('brief')}>
            {busy === 'brief' ? <LoaderCircle className="spin" size={18}/> : <Sparkles size={18}/>} {busy === 'brief' ? 'Generating…' : generated ? 'Regenerate brief and answers' : 'Generate brief and answers'}
          </button></div>
        </>}

        {source === 'chatgpt' && <>
          <p className="ai-note">Prepare a prompt here, review its excerpts, and paste it into your own ChatGPT conversation. Paste back the JSON reply to show its answers here.</p>
          {!prompt ? <button className="button primary" disabled={Boolean(busy)} onClick={prepare}>{busy === 'prompt' ? <LoaderCircle className="spin" size={17}/> : <Sparkles size={17}/>}Prepare ChatGPT prompt</button> : <>
            <label className="ai-label" htmlFor="chatgpt-prompt">Prompt with excerpts from {prompt.files} files</label>
            <textarea id="chatgpt-prompt" className="prompt-text" readOnly value={prompt.prompt} rows={6}/>
            <div className="ai-generate-row"><button className="button secondary" onClick={copyPrompt}>{copied ? 'Prompt copied' : 'Copy prompt'}</button><a className="inline-link" href="https://chatgpt.com/" target="_blank" rel="noreferrer">Open ChatGPT <ArrowUpRight size={15}/></a></div>
            <form onSubmit={importReply}>
              <label className="ai-label" htmlFor="chatgpt-reply">ChatGPT reply</label>
              <textarea id="chatgpt-reply" value={reply} rows={4} maxLength={30000} disabled={Boolean(busy)} placeholder="Paste the full JSON reply here" onChange={event => setReply(event.target.value)}/>
              <button className="button primary" disabled={Boolean(busy) || reply.trim().length < 2}>{busy === 'import' ? <LoaderCircle className="spin" size={17}/> : <ArrowRight size={17}/>}Add ChatGPT answers</button>
            </form>
          </>}
        </>}

        {source === 'local' && <p className="ai-note">Ask individual questions using the Ollama model on this computer.</p>}
        {statusError && <div>
          <p className="error-text ai-error" role="alert"><CircleAlert size={17}/>{statusError}</p>
          <button className="text-button" onClick={() => setStatusAttempt(value => value + 1)}>Retry model check</button>
        </div>}
        {error && <p className="error-text ai-error" role="alert"><CircleAlert size={17}/>{error}</p>}
      </section>

      {generated && <div className="ai-result" role="status"><Sparkles size={19}/><strong>Brief ready</strong>
        {generated.paragraphs.length > 0 && <button className="inline-link" onClick={openOverview}><BookOpen size={16}/> Read the overview</button>}
        {generated.questions.length > 0 && <button className="inline-link" onClick={openInterview}><GraduationCap size={17}/> Practice the answers</button>}
      </div>}

      {(cloud || useLocalModels || presets.length > 0) && <section className="brief-section ai-section">
        <div className="section-title"><h2>Ask about the repository</h2></div>
        {presets.length > 0 && <>
          <p className="ai-note">Choose a question to see a prepared answer from the indexed source.</p>
          <div className="preset-questions">{shownPresets.map(item => <button key={item.question} aria-pressed={answeredQuestion === item.question && answer?.model === 'Repository sources'} disabled={Boolean(busy)} onClick={() => showPreset(item)}>{item.question}</button>)}
            {presets.length > 8 && <button aria-expanded={morePresets} onClick={() => setMorePresets(value => !value)}>{morePresets ? 'Show fewer' : 'More questions (' + (presets.length - 8) + ')'}</button>}
          </div>
        </>}
        {answer && <div className="ai-answer" aria-live="polite">
          <div className="ai-answer-heading"><h3>{answeredQuestion}</h3><span>{answer.model}</span></div>
          <p>{answer.answer}</p>
          <div className="question-sources">{Object.values(answer.citations).map((evidence, index) => <button key={index} className="source-link" onClick={() => openSource(evidence)}>{evidence.path}:{evidence.line}<ArrowUpRight size={14}/></button>)}</div>
        </div>}
        {(useLocalModels || (cloud && activeProvider)) && <form className="ai-question-form" onSubmit={event => generate('question', event)}>
          <label className="ai-label" htmlFor="repo-question">Your question</label>
          <textarea id="repo-question" value={question} maxLength={1400} rows={3} disabled={Boolean(busy)} placeholder="How does a request move through this project?" onChange={event => setQuestion(event.target.value)}/>
          <button className="button primary" disabled={!canAsk || Boolean(busy) || question.trim().length < 2}>{busy === 'question' ? <LoaderCircle className="spin" size={17}/> : <ArrowRight size={17}/>}{useLocalModels ? 'Ask local models' : 'Ask ' + activeProvider?.name}</button>
        </form>}
        {questionError && <p className="error-text ai-error" role="alert"><CircleAlert size={17}/>{questionError}</p>}
      </section>}
      {source === 'local' && <Investigation repo={repo} selected={selected} citation={openSource}/>}
    </div>
  </main>
}

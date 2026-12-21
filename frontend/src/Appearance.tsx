import { useLayoutEffect, useState } from 'react'
import { Monitor, Moon, Sun } from 'lucide-react'

const modes = { System: Monitor, Light: Sun, Dark: Moon }
type Mode = keyof typeof modes
const key = 'repovision-appearance'
const dark = window.matchMedia('(prefers-color-scheme: dark)')

function preference(): Mode {
  try {
    const value = localStorage.getItem(key)
    if (value === 'Light' || value === 'Dark') return value
  } catch { /* The current tab still supports all three appearances. */ }
  return 'System'
}

export function Appearance() {
  const [mode, setMode] = useState(preference)
  useLayoutEffect(() => {
    function apply() {
      const night = mode === 'Dark' || (mode === 'System' && dark.matches)
      document.documentElement.dataset.theme = night ? 'dark' : 'light'
      document.querySelector('meta[name=theme-color]')?.setAttribute('content', night ? '#141416' : '#f6f6f8')
    }
    apply()
    dark.addEventListener('change', apply)
    return () => dark.removeEventListener('change', apply)
  }, [mode])

  function select(next: Mode) {
    setMode(next)
    try { localStorage.setItem(key, next) } catch { /* Storage may be disabled. */ }
  }
  const Current = modes[mode]
  return <div className="appearance" role="group" aria-label="Appearance">
    {(Object.keys(modes) as Mode[]).map(name => {
      const Icon = modes[name]
      return <button key={name} title={name + ' theme'} aria-label={name + ' theme'} aria-pressed={mode === name} onClick={() => select(name)}>
        <Icon size={16}/>
      </button>
    })}
    <label><Current size={18}/><select aria-label="Theme" value={mode} onChange={event => select(event.target.value as Mode)}>
      {Object.keys(modes).map(name => <option key={name}>{name}</option>)}
    </select></label>
  </div>
}

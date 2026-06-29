import { clearApiKey } from '../apiKey'

interface Props {
  value: string
  onChange: (v: string) => void
  remember: boolean
  onRememberChange: (b: boolean) => void
}

/** Shared API-key input used by the AI modals: password field + remember toggle + clear button,
 *  with a note on storage and a reminder to set a spend limit. */
export function ApiKeyField({ value, onChange, remember, onRememberChange }: Props) {
  const clear = () => { clearApiKey(); onChange('') }
  return (
    <>
      <label className="field">
        <span>API key</span>
        <input type="password" placeholder="sk-ant-…" value={value} onChange={(e) => onChange(e.target.value)} />
      </label>
      <div className="ai-key-row">
        <label className="ai-remember" title="Off = your key is kept only until you close this tab (never written to disk).">
          <input type="checkbox" checked={remember} onChange={(e) => onRememberChange(e.target.checked)} />
          Remember on this device
        </label>
        <button className="ai-key-clear" onClick={clear} disabled={!value} title="Remove the saved key from this browser">
          Clear key
        </button>
      </div>
      <div className="hint ai-key-note">
        🔒 Stored only in this browser and sent straight to Anthropic — never to our servers. Get a key at{' '}
        <b>console.anthropic.com</b>, and set a <b>spend limit</b> on it (Settings → Limits) so a leaked key can’t run up charges.
      </div>
    </>
  )
}

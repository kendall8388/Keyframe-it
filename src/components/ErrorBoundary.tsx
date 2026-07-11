import { Component, type ErrorInfo, type ReactNode } from 'react'
import { useStore } from '../store'

interface Props {
  children: ReactNode
}
interface State {
  error: Error | null
}

/**
 * Top-level crash guard. The canvas render and pose math run on user/imported data, so a single
 * bad value (a NaN transform, a malformed Spine import) could throw mid-render and blank the whole
 * app. This catches that, shows a recovery screen instead of a white page, and reassures the user
 * their work is autosaved locally — so a reload restores it rather than losing it.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // Keep a breadcrumb in the console for bug reports; we don't ship this anywhere.
    console.error('Keyframe.it crashed:', error, info.componentStack)
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <div className="crash-screen">
        <div className="crash-card">
          <div className="crash-icon">⚠</div>
          <h2>Something broke</h2>
          <p>
            Keyframe.it hit an unexpected error and stopped to avoid making things worse. Your work
            is autosaved locally in this browser, so reloading should bring it right back.
          </p>
          <div className="crash-actions">
            <button className="crash-btn primary" onClick={() => window.location.reload()}>
              Reload the app
            </button>
            <button
              className="crash-btn"
              onClick={() => this.setState({ error: null })}
              title="Dismiss this screen and try to keep going without reloading"
            >
              Try to continue
            </button>
            <button
              className="crash-btn"
              onClick={() => {
                // escape hatch when the crash comes from the project itself (reloading
                // would just restore the same broken doc): open a blank project instead.
                // Saved projects stay in the Projects list.
                try {
                  useStore.getState().newDoc()
                } catch { /* store itself broken — reload is the only option left */ }
                this.setState({ error: null })
              }}
              title="Open a blank project (your saved projects are kept in the Projects list)"
            >
              Start fresh
            </button>
          </div>
          <details className="crash-details">
            <summary>Technical details</summary>
            <pre>{`${error.message}\n\n${error.stack ?? ''}`}</pre>
          </details>
          <p className="crash-foot">
            If this keeps happening, please report it from the ☕ Support menu so it can be fixed.
          </p>
        </div>
      </div>
    )
  }
}

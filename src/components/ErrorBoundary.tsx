import React from 'react'
import { AlertTriangle, RotateCcw } from 'lucide-react'
import { AppLanguage } from '../types/scene'
import { t } from '../utils/i18n'

interface ErrorBoundaryProps {
  children: React.ReactNode
  scope?: 'app' | 'viewport'
  language?: AppLanguage
}

interface ErrorBoundaryState {
  hasError: boolean
  message: string
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props)
    this.state = { hasError: false, message: '' }
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || String(error)
    }
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error(`[ErrorBoundary:${this.props.scope ?? 'app'}]`, error, info.componentStack)
  }

  private handleReset = () => {
    if (this.props.scope === 'viewport') {
      this.setState({ hasError: false, message: '' })
    } else {
      window.location.reload()
    }
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children
    }

    const lang: AppLanguage = this.props.language ?? 'en'
    const isViewport = this.props.scope === 'viewport'

    return (
      <div
        className={
          isViewport
            ? 'flex-1 h-full flex items-center justify-center bg-[#0d121c] p-6 text-slate-200'
            : 'w-screen h-screen flex items-center justify-center bg-slate-950 p-6 text-slate-200'
        }
      >
        <div className="max-w-md w-full rounded-xl border border-rose-800/70 bg-slate-900/95 p-5 shadow-2xl space-y-3">
          <div className="flex items-center gap-2.5 text-rose-300">
            <AlertTriangle className="w-5 h-5 shrink-0" />
            <h2 className="text-sm font-semibold">
              {isViewport
                ? t(lang, '3D Viewport Crashed', '3D-visningen krasjet')
                : t(lang, 'Something Went Wrong', 'Noe gikk galt')}
            </h2>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">
            {isViewport
              ? t(
                  lang,
                  'The WebGL 3D view encountered an error (often caused by GPU driver reset or high VRAM usage). Your project files are safe.',
                  'WebGL 3D-visningen traff en feil (ofte GPU-driver reset eller høyt VRAM-bruk). Prosjektfilene dine er trygge.'
                )
              : t(
                  lang,
                  'An unexpected UI error occurred. Click below to reload PromptRig3D.',
                  'Det oppsto en uventet feil i grensesnittet. Klikk under for å laste PromptRig3D på nytt.'
                )}
          </p>
          {this.state.message && (
            <pre className="text-[10px] font-mono text-rose-200/90 bg-slate-950/80 border border-slate-800 rounded p-2 overflow-x-auto whitespace-pre-wrap break-words max-h-28">
              {this.state.message}
            </pre>
          )}
          <button
            type="button"
            onClick={this.handleReset}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium transition"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {isViewport
              ? t(lang, 'Recover Viewport', 'Gjenopprett visning')
              : t(lang, 'Reload App', 'Last på nytt')}
          </button>
        </div>
      </div>
    )
  }
}

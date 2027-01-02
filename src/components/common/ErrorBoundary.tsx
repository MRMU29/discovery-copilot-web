import { Component, type ErrorInfo, type ReactNode } from 'react'
import { translate } from '@/lib/i18n'
import { describeError } from '@/lib/errors'
import { Button } from '@/components/ui/Button'
import { downloadRawRecoveryDump } from '@/services/backup/raw-recovery'

interface Props {
  children: ReactNode
}

interface State {
  error: Error | null
  recoveryError: string | null
}

/**
 * App-level error boundary (§audit P1-4): without one, any render-time throw
 * (a corrupt row surfacing through a page, a bad lazy chunk) leaves a blank
 * screen with no way out. The fallback keeps the data intact — it does not
 * mutate IndexedDB — and offers a reload plus an explicit raw-data export
 * escape hatch that bypasses schema validation when a corrupt row blocks the
 * normal backup path. Class component because React only exposes
 * `componentDidCatch` to classes; the copy goes through `translate()` since
 * hooks are unavailable here.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, recoveryError: null }

  static getDerivedStateFromError(error: Error): State {
    return { error, recoveryError: null }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // No telemetry by design: surface it in the console so a user can copy it
    // into an issue, nothing is sent anywhere.
    console.error('[dc] render error', error, info.componentStack)
  }

  handleRawExport = async (): Promise<void> => {
    this.setState({ recoveryError: null })
    try {
      await downloadRawRecoveryDump()
    } catch (err) {
      this.setState({ recoveryError: describeError(err, translate) })
    }
  }

  render(): ReactNode {
    const { error, recoveryError } = this.state
    if (!error) return this.props.children
    return (
      <div className="flex min-h-dvh items-center justify-center bg-canvas px-4 py-10">
        <div
          role="alert"
          className="w-full max-w-lg rounded-lg border border-danger/25 bg-surface-1 px-5 py-6 shadow-card sm:px-6 sm:py-8"
        >
          <h1 className="text-card-title text-ink">{translate('common.errorTitle')}</h1>
          <p className="mt-2 text-body-sm text-ink-muted">{translate('error.boundaryHint')}</p>
          <p className="mt-3 overflow-wrap-anywhere rounded-md bg-surface-2 px-3 py-2 font-mono text-caption text-ink-secondary">
            {describeError(error, translate)}
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <Button onClick={() => window.location.reload()}>{translate('error.boundaryReload')}</Button>
            <Button
              variant="secondary"
              className="min-h-11"
              onClick={() => void this.handleRawExport()}
            >
              {translate('error.boundaryRawExport')}
            </Button>
          </div>
          <p className="mt-2 text-caption text-ink-muted">{translate('error.boundaryRawHint')}</p>
          {recoveryError && (
            <p role="alert" className="mt-2 text-body-sm text-danger">
              {translate('error.boundaryRawFailed', { message: recoveryError })}
            </p>
          )}
        </div>
      </div>
    )
  }
}

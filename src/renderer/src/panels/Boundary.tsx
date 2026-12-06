import { Component, type ReactNode } from 'react'

/** Keeps one failing panel from taking the whole window down; offers a retry and keeps the project intact. */
export class Boundary extends Component<{ name: string; children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  componentDidCatch(error: Error) {
    window.api.logRendererFault(`[${this.props.name}] ${error.stack ?? error.message}`)
    console.error(`[${this.props.name}]`, error)
  }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="boundary">
        <b>{this.props.name} hit a problem and was paused.</b>
        <span>Your project is safe. {this.state.error.message}</span>
        <button className="btn small" onClick={() => this.setState({ error: null })}>Try again</button>
      </div>
    )
  }
}

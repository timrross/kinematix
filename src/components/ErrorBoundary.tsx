/**
 * Last line of defence. If something throws while drawing, show a calm recovery
 * screen. Nothing here deletes the rider's work: a reset sets the saved design
 * aside, and it can be downloaded first.
 */

import { Component, type ReactNode } from 'react';
import { downloadText, rawLast, setLastAside } from '../persistence/serialize';

interface State { error: Error | null }

const reload = () => {
  history.replaceState(null, '', location.pathname + location.search);
  location.reload();
};

export default class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  render() {
    if (!this.state.error) return this.props.children;
    const saved = rawLast();
    return (
      <div className="boundary">
        <div className="boundary-card" role="alert">
          <h1>Something jammed</h1>
          <p>The design couldn’t be drawn. Your last saved design is still in this browser.</p>
          <p className="boundary-detail">{this.state.error.message}</p>
          <div className="btn-row">
            <button className="btn btn-primary" onClick={reload}>Try again</button>
            {saved && <button className="btn" onClick={() => downloadText('rescued.kinematix.json', saved)}>Download my design</button>}
            <button className="btn" onClick={() => { setLastAside(); reload(); }}>Start with a working bike</button>
          </div>
        </div>
      </div>
    );
  }
}

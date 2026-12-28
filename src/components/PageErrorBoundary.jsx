import React from "react";

export default class PageErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null, retryKey: 0 };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error("[Adret page]", this.props.label, error, info);
  }

  retry = () => {
    this.setState((state) => ({ error: null, retryKey: state.retryKey + 1 }));
  };

  render() {
    if (!this.state.error) {
      return <React.Fragment key={this.state.retryKey}>{this.props.children}</React.Fragment>;
    }

    const message = String(this.state.error?.message || "The page could not be loaded.");
    return (
      <section className="page-error-state" role="alert" aria-live="assertive">
        <span className="page-error-kicker">Page recovery</span>
        <h1>We couldn’t open {this.props.label}.</h1>
        <p>
          Retry this page. If you were editing when it stopped, check that your
          latest changes appear after it reloads.
        </p>
        <details>
          <summary>Technical detail</summary>
          <code>{message}</code>
        </details>
        <div className="page-error-actions">
          <button type="button" className="primary" onClick={this.retry}>
            Retry page
          </button>
          {this.props.label !== "Settings" && (
            <button type="button" onClick={() => this.props.onNavigate?.("settings")}>
              Open Settings
            </button>
          )}
        </div>
      </section>
    );
  }
}

import { Component, type ReactNode } from "react";
import { ErrorState } from "@/components/shared/FeedbackStates";

/** One broken page shows a message and a way out. The menu and the other pages keep working. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="px-4 py-16">
        <ErrorState
          title="This page could not be shown"
          description="Load it again. If it keeps happening, tell the Board what you were doing."
          onRetry={() => window.location.reload()}
        />
      </div>
    );
  }
}

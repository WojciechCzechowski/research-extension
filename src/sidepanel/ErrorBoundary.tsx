import { Component, type ReactNode } from 'react';

type Props = { fallback: ReactNode; children: ReactNode };

// Keeps a render error in one panel section from taking down the whole panel
// (SPEC.md, "UI"). The fallback is re-rendered with fresh props, so it can
// show the latest data.
export class ErrorBoundary extends Component<Props, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: unknown) {
    console.error('A panel section could not be shown', error);
  }

  override render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export function SectionFailed() {
  return <p>This part of the panel could not be shown.</p>;
}

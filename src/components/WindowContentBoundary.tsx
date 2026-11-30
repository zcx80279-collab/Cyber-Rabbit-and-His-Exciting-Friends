import React from 'react';

interface WindowContentBoundaryProps {
  children: React.ReactNode;
  windowLabel?: string;
  onClose?: () => void;
}

/** A broken window view must not unmount the desktop or other open documents. */
export class WindowContentBoundary extends React.Component<
  WindowContentBoundaryProps,
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    console.error('Window view failed:', error);
  }

  render() {
    if (this.state.failed) {
      return (
        <div
          role="alert"
          className="fixed inset-x-4 top-16 z-[95] mx-auto max-w-md rounded-xl border border-[#e5a2ff]/60 bg-[#140a24]/95 p-5 text-sm text-purple-100 shadow-[0_0_24px_rgba(177,107,224,0.35)]"
        >
          <p className="font-semibold text-[#f3d4ff]">
            {this.props.windowLabel
              ? `${this.props.windowLabel} 창을 표시하지 못했어요.`
              : '이 창을 표시하지 못했어요.'}{' '}
            저장된 자료는 삭제하지 않았어요.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              className="rounded border border-purple-300/60 bg-purple-900/50 px-3 py-1.5 text-xs hover:bg-purple-800/70"
              onClick={() => this.setState({ failed: false })}
            >
              다시 시도
            </button>
            {this.props.onClose && (
              <button
                type="button"
                className="rounded border border-pink-300/50 bg-pink-950/50 px-3 py-1.5 text-xs hover:bg-pink-900/60"
                onClick={this.props.onClose}
              >
                창 닫기
              </button>
            )}
          </div>
          <p className="mt-2 text-xs opacity-75">
            계속되면 이 창을 닫고 환경설정에서 백업 상태를 확인해 주세요.
          </p>
        </div>
      );
    }
    return this.props.children;
  }
}

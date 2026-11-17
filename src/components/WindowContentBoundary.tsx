import React from 'react';
/** A broken folder view must not unmount the desktop or other open documents. */
export class WindowContentBoundary extends React.Component<React.PropsWithChildren, {failed: boolean}> {
  state = {failed: false};
  static getDerivedStateFromError() {return {failed: true};}
  componentDidCatch(error: Error) {console.error('Window view failed:', error);}
  render() {
    if (this.state.failed) return <div role="alert" className="p-5 text-sm text-purple-100"><p>이 창을 표시하지 못했어요. 저장된 자료는 삭제하지 않았어요.</p><button type="button" className="mt-3 px-3 py-2 border border-purple-300 rounded" onClick={() => this.setState({failed: false})}>다시 시도</button><p className="mt-2 text-xs opacity-70">계속되면 이 창을 닫고 환경설정에서 백업 상태를 확인해 주세요.</p></div>;
    return this.props.children;
  }
}

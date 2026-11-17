import React, {lazy, Suspense} from 'react';
import type {CharacterLoreArchiveViewProps} from './CharacterLoreArchiveView';
const Archive = lazy(() => import('./CharacterLoreArchiveView').then(module => ({default: module.CharacterLoreArchiveView})));
export function LazyArchiveView(props: CharacterLoreArchiveViewProps) {
  return (
    <Suspense fallback={<div role="status" className="p-5 text-xs text-purple-200">아카이브를 불러오는 중…</div>}>
      <Archive {...props} />
    </Suspense>
  );
}

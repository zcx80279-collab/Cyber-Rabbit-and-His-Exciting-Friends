import {useEffect, useState} from 'react';
import {getImage} from '../utils/imageStorage';
export function useStoredMediaUrl(src?: string) {
  const [resolved, setResolved] = useState({src, url: src?.startsWith('idb://') ? '' : src || '', error: ''});
  useEffect(() => {
    let active = true, objectUrl = '';
    if (!src?.startsWith('idb://')) {setResolved({src, url: src || '', error: ''}); return;}
    void getImage(src.slice(6)).then(blob => {
      if (!active) return;
      if (!blob) throw new Error('저장된 오디오를 찾지 못했어요. 원본 파일을 다시 선택해 주세요.');
      objectUrl = URL.createObjectURL(blob); setResolved({src, url: objectUrl, error: ''});
    }).catch(error => {if (active) setResolved({src, url: '', error: error instanceof Error ? error.message : '오디오 읽기 실패'});});
    return () => {active = false; if (objectUrl) URL.revokeObjectURL(objectUrl);};
  }, [src]);
  return resolved.src === src ? resolved : {src, url: src?.startsWith('idb://') ? '' : src || '', error: ''};
}

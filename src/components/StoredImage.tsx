import React, {useEffect, useState} from 'react';
import {acquireImageObjectUrl, releaseImageObjectUrl} from '../utils/imageStorage';

const DEFAULT_FALLBACK = '/assets/aistudio/1793230512950_1__1__1d7eec28.png';

export interface StoredImageProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  fallbackSrc?: string;
}

export const StoredImage = React.memo(function StoredImage({
  src,
  fallbackSrc = DEFAULT_FALLBACK,
  onError,
  ...props
}: StoredImageProps) {
  const safeInitial =
    typeof src === 'string' && src.trim() && !src.startsWith('idb://') && !src.startsWith('blob:')
      ? src.trim()
      : fallbackSrc;
  const [resolved, setResolved] = useState<string>(safeInitial);

  useEffect(() => {
    let active = true;
    let acquiredKey: string | null = null;
    let acquiredUrl: string | null = null;
    const trimmed = typeof src === 'string' ? src.trim() : '';

    if (!trimmed || trimmed === 'null' || trimmed === 'undefined') {
      setResolved(fallbackSrc);
      return;
    }

    if (!trimmed.startsWith('idb://')) {
      setResolved(trimmed);
      return;
    }

    const imageKey = trimmed.slice(6);
    void acquireImageObjectUrl(imageKey)
      .then((objectUrl) => {
        if (!active) {
          if (objectUrl) releaseImageObjectUrl(imageKey, objectUrl);
          return;
        }
        if (objectUrl) {
          acquiredKey = imageKey;
          acquiredUrl = objectUrl;
          setResolved(objectUrl);
        } else {
          setResolved(fallbackSrc);
        }
      })
      .catch(() => {
        if (active) setResolved(fallbackSrc);
      });

    return () => {
      active = false;
      if (acquiredKey && acquiredUrl) {
        releaseImageObjectUrl(acquiredKey, acquiredUrl);
      }
    };
  }, [src, fallbackSrc]);

  return (
    <img
      decoding="async"
      {...props}
      src={resolved || fallbackSrc}
      onError={(e) => {
        if (e.currentTarget.src && !e.currentTarget.src.endsWith(fallbackSrc)) {
          setResolved(fallbackSrc);
        }
        onError?.(e);
      }}
    />
  );
});

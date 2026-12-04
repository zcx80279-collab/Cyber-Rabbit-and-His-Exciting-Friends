import { useEffect, useId, useState } from 'react';
import {
  Clock,
  FolderOpen,
  Globe,
  Keyboard,
  Layers,
  Monitor,
  Mouse,
  Type,
  Volume2,
} from 'lucide-react';
import type { MacroActionType, StreamDeckIconId } from '../utils/streamDeckState';
import {
  getCachedIconUrl,
  loadStoredIconUrl,
  subscribeIconUrlUpdates,
} from '../utils/streamDeckIconLibrary';

export function StreamDeckDockIcon({ className = 'w-full h-full' }: { className?: string }) {
  const uid = useId().replace(/:/g, '');
  const strokeGrad = `sdd-stroke-${uid}`;
  const keyGrad = `sdd-key-${uid}`;
  const glowFilter = `sdd-glow-${uid}`;

  return (
    <svg
      viewBox="0 0 72 72"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={strokeGrad} x1="10" y1="8" x2="62" y2="64" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#00f3ff" />
          <stop offset="52%" stopColor="#a855f7" />
          <stop offset="100%" stopColor="#f472b6" />
        </linearGradient>
        <linearGradient id={keyGrad} x1="16" y1="28" x2="56" y2="54" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38e8ff" />
          <stop offset="50%" stopColor="#c084fc" />
          <stop offset="100%" stopColor="#f472b6" />
        </linearGradient>
        <filter id={glowFilter} x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="0" stdDeviation="1.8" floodColor="#00f3ff" floodOpacity="0.65" />
          <feDropShadow dx="0" dy="0" stdDeviation="2.2" floodColor="#d946ef" floodOpacity="0.45" />
        </filter>
      </defs>

      <g filter={`url(#${glowFilter})`}>
        {/* Rabbit Ears */}
        <path
          d="M23 23C22.4 13.5 24.8 9 28 9C30.4 9 32 13 32.4 20.5"
          stroke={`url(#${strokeGrad})`}
          strokeWidth="2.8"
          strokeLinecap="round"
        />
        <path
          d="M49 23C49.6 13.5 47.2 9 44 9C41.6 9 40 13 39.6 20.5"
          stroke={`url(#${strokeGrad})`}
          strokeWidth="2.8"
          strokeLinecap="round"
        />

        {/* Chamfered Octagonal Deck Housing (transparent interior) */}
        <path
          d="M17 22H55L61 28V54L55 60H17L11 54V28L17 22Z"
          stroke={`url(#${strokeGrad})`}
          strokeWidth="2.8"
          strokeLinejoin="round"
        />

        {/* Corner Tech Accents */}
        <path d="M16 26H21M51 26H56" stroke="#80e5ee" strokeWidth="1.6" strokeLinecap="round" opacity="0.8" />

        {/* 3x2 Stream Deck Neon Key Grid */}
        <rect x="18" y="31" width="9" height="9" rx="2.2" stroke={`url(#${keyGrad})`} strokeWidth="2.1" />
        <rect x="31.5" y="31" width="9" height="9" rx="2.2" stroke={`url(#${keyGrad})`} strokeWidth="2.1" />
        <rect x="45" y="31" width="9" height="9" rx="2.2" stroke={`url(#${keyGrad})`} strokeWidth="2.1" />

        <rect x="18" y="44" width="9" height="9" rx="2.2" stroke={`url(#${keyGrad})`} strokeWidth="2.1" />
        <rect x="31.5" y="44" width="9" height="9" rx="2.2" stroke={`url(#${keyGrad})`} strokeWidth="2.1" />
        <rect x="45" y="44" width="9" height="9" rx="2.2" stroke={`url(#${keyGrad})`} strokeWidth="2.1" />
      </g>
    </svg>
  );
}

export function RabbitDeckLogoSvg({ className = 'w-6 h-6' }: { className?: string }) {
  const uid = useId().replace(/:/g, '');
  const gradId = `rdeck-logo-${uid}`;

  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="6" y1="4" x2="30" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38e8ff" />
          <stop offset="100%" stopColor="#d946ef" />
        </linearGradient>
      </defs>
      <path
        d="M11 14C11 7.5 13 4 15 4C16.5 4 17.5 7 17.5 11.5M25 14C25 7.5 23 4 21 4C19.5 4 18.5 7 18.5 11.5"
        stroke={`url(#${gradId})`}
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <rect
        x="7"
        y="12"
        width="22"
        height="18"
        rx="8"
        stroke={`url(#${gradId})`}
        strokeWidth="2.2"
      />
      <circle cx="13.5" cy="20" r="1.7" fill="#38e8ff" />
      <circle cx="22.5" cy="20" r="1.7" fill="#e879f9" />
      <path
        d="M15.5 23.5C16.3 24.5 17.3 24.5 18 23.5C18.7 24.5 19.7 24.5 20.5 23.5"
        stroke={`url(#${gradId})`}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function StreamDeckButtonIcon({
  iconId,
  customIconDataUrl,
  className = 'w-9 h-9',
  variant = 'neon',
}: {
  iconId: StreamDeckIconId;
  customIconDataUrl?: string;
  className?: string;
  variant?: 'neon' | 'crisp-white';
}) {
  const uid = useId().replace(/:/g, '');
  const neonGrad = `sdb-neon-${uid}`;
  const isIdbRef = Boolean(customIconDataUrl && customIconDataUrl.startsWith('idb://'));
  const [resolvedIdbUrl, setResolvedIdbUrl] = useState<string | null>(() =>
    isIdbRef && customIconDataUrl ? getCachedIconUrl(customIconDataUrl) ?? null : null
  );

  useEffect(() => {
    if (!customIconDataUrl || !customIconDataUrl.startsWith('idb://')) {
      setResolvedIdbUrl(null);
      return;
    }

    let cancelled = false;
    const cached = getCachedIconUrl(customIconDataUrl);
    if (cached) {
      setResolvedIdbUrl(cached);
    } else {
      setResolvedIdbUrl(null);
    }

    const unsubscribe = subscribeIconUrlUpdates(() => {
      if (cancelled) return;
      const next = getCachedIconUrl(customIconDataUrl);
      if (next) setResolvedIdbUrl(next);
    });

    void loadStoredIconUrl(customIconDataUrl).then((url) => {
      if (!cancelled && url) {
        setResolvedIdbUrl(url);
      }
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [customIconDataUrl]);

  const effectiveCustomUrl = customIconDataUrl
    ? isIdbRef
      ? resolvedIdbUrl
      : customIconDataUrl
    : null;

  if (effectiveCustomUrl) {
    return (
      <img
        src={effectiveCustomUrl}
        alt=""
        className={`${className} object-contain rounded`}
        draggable={false}
      />
    );
  }

  const isWhite = variant === 'crisp-white';
  const gradDefs = isWhite ? null : (
    <defs>
      <linearGradient id={neonGrad} x1="6" y1="6" x2="34" y2="34" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#38f3ff" />
        <stop offset="52%" stopColor="#8be9fd" />
        <stop offset="100%" stopColor="#d966ff" />
      </linearGradient>
    </defs>
  );
  const stroke = isWhite ? '#ffffff' : `url(#${neonGrad})`;
  const solidFill = isWhite ? '#ffffff' : `url(#${neonGrad})`;
  const accentCyan = isWhite ? '#ffffff' : '#38f3ff';
  const accentPink = isWhite ? '#ffffff' : '#d966ff';

  switch (iconId) {
    case 'browser':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          {gradDefs}
          <rect x="6" y="8" width="21" height="17" rx="2.4" stroke={stroke} strokeWidth="2.3" />
          <path d="M6 13H27" stroke={stroke} strokeWidth="2" />
          <rect
            x="13"
            y="14.5"
            width="21"
            height="17"
            rx="2.4"
            fill={isWhite ? 'rgba(65,125,165,0.85)' : '#0d1428'}
            stroke={stroke}
            strokeWidth="2.3"
          />
          <path d="M13 19.5H34" stroke={stroke} strokeWidth="2" />
          <circle cx="16.5" cy="17" r="1" fill={accentCyan} />
          <circle cx="19.5" cy="17" r="1" fill={accentPink} />
          <circle cx="30" cy="17" r="1" fill={accentCyan} />
        </svg>
      );
    case 'draw':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          {gradDefs}
          <path d="M26 8.5L31.5 14L15 30.5L8.5 31.8L9.8 25.2L26 8.5Z" stroke={stroke} strokeWidth="2.4" strokeLinejoin="round" />
          <path d="M22.8 11.8L28.2 17.2" stroke={stroke} strokeWidth="2.2" />
          <path d="M10.8 24.5L15.5 29.2" stroke={stroke} strokeWidth="1.9" />
        </svg>
      );
    case '3d':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          {gradDefs}
          <path d="M20 7.5L30.5 13.5V26.5L20 32.5L9.5 26.5V13.5L20 7.5Z" fill={isWhite ? 'rgba(255,255,255,0.2)' : 'rgba(56,243,255,0.12)'} stroke={stroke} strokeWidth="2.4" strokeLinejoin="round" />
          <path d="M9.5 13.5L20 19.5L30.5 13.5M20 19.5V32.5" stroke={stroke} strokeWidth="2.3" strokeLinejoin="round" />
        </svg>
      );
    case 'video':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          {gradDefs}
          <rect x="6" y="10" width="28" height="20" rx="2.5" stroke={stroke} strokeWidth="2.3" />
          <path d="M11 10V30M29 10V30" stroke={stroke} strokeWidth="2" />
          <path d="M6.5 15H11M6.5 20H11M6.5 25H11M29 15H33.5M29 20H33.5M29 25H33.5" stroke={stroke} strokeWidth="1.9" />
          <path d="M17.5 15.5L24.5 20L17.5 24.5V15.5Z" fill={solidFill} />
        </svg>
      );
    case 'setting':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          {gradDefs}
          <path
            d="M17.4 6.5H22.6L23.5 10.1C24.4 10.4 25.3 10.8 26.1 11.4L29.4 9.5L33.1 13.2L31.2 16.5C31.8 17.3 32.2 18.2 32.5 19.1L36 20V25.2L32.4 26.1C32.1 27 31.7 27.9 31.1 28.7L33 32L29.3 35.7L26 33.8C25.2 34.4 24.3 34.8 23.4 35.1L22.5 38.5H17.3L16.4 35C15.5 34.7 14.6 34.3 13.8 33.7L10.5 35.6L6.8 31.9L8.7 28.6C8.1 27.8 7.7 26.9 7.4 26L4 25.1V19.9L7.5 19C7.8 18.1 8.2 17.2 8.8 16.4L6.9 13.1L10.6 9.4L13.9 11.3C14.7 10.7 15.6 10.3 16.5 10L17.4 6.5Z"
            transform="scale(0.84) translate(3.8 2.2)"
            fill={isWhite ? '#ffffff' : 'rgba(56,243,255,0.16)'}
            stroke={stroke}
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <circle cx="20" cy="21" r="4.8" fill={isWhite ? 'rgba(65,125,165,0.95)' : '#0d1428'} stroke={stroke} strokeWidth="2.1" />
        </svg>
      );
    case 'audio':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          {gradDefs}
          <path d="M5.5 23V18.5C5.5 13 9.8 9 14.8 9C19.8 9 23.8 13 23.8 18.5V23" stroke={stroke} strokeWidth="2.3" strokeLinecap="round" />
          <rect x="4" y="20.5" width="4.2" height="8" rx="2" fill={solidFill} />
          <rect x="21" y="20.5" width="4.2" height="8" rx="2" fill={solidFill} />
          <path d="M28 19V22M31 15.5V25.5M34 12.5V28.5M37 17.5V23.5" stroke={stroke} strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      );
    case 'game':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          {gradDefs}
          <path
            d="M11.5 13.5H28.5C32.2 13.5 34.8 17.2 34.2 23.2C33.6 27.6 30.4 29.2 27.8 27L25 24.5H15L12.2 27C9.6 29.2 6.4 27.6 5.8 23.2C5.2 17.2 7.8 13.5 11.5 13.5Z"
            stroke={stroke}
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          <path d="M13 17.2V21.6M10.8 19.4H15.2" stroke={stroke} strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="26.5" cy="17.8" r="1.25" fill={accentCyan} />
          <circle cx="29" cy="20" r="1.25" fill={accentPink} />
          <circle cx="24" cy="20" r="1.25" fill={accentCyan} />
          <circle cx="26.5" cy="22.2" r="1.25" fill={accentPink} />
        </svg>
      );
    case 'folder':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          {gradDefs}
          <path d="M6 12C6 10.3 7.3 9 9 9H16.2L19 12.2H31C32.7 12.2 34 13.5 34 15.2V28.5C34 30.2 32.7 31.5 31 31.5H9C7.3 31.5 6 30.2 6 28.5V12Z" stroke={stroke} strokeWidth="2.4" strokeLinejoin="round" />
          <path d="M6 16.5H34" stroke={stroke} strokeWidth="2" />
        </svg>
      );
    case 'note':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          {gradDefs}
          <rect x="9" y="7" width="22" height="26" rx="3" stroke={stroke} strokeWidth="2.4" />
          <path d="M14 14.5H26M14 20H26M14 25.5H22" stroke={stroke} strokeWidth="2.3" strokeLinecap="round" />
        </svg>
      );
    case 'download':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          {gradDefs}
          <path d="M20 8V23M20 23L13.5 16.5M20 23L26.5 16.5" stroke={stroke} strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M8.5 24.5V28.5C8.5 30.2 9.8 31.5 11.5 31.5H28.5C30.2 31.5 31.5 30.2 31.5 28.5V24.5" stroke={stroke} strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'web':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          {gradDefs}
          <circle cx="20" cy="20" r="10.2" stroke={stroke} strokeWidth="2.3" />
          <ellipse cx="20" cy="20" rx="4.8" ry="10.2" stroke={stroke} strokeWidth="1.9" />
          <path d="M10 20H30" stroke={stroke} strokeWidth="1.9" />
          <ellipse cx="20" cy="20" rx="15" ry="5.5" transform="rotate(-18 20 20)" stroke={stroke} strokeWidth="2" />
        </svg>
      );
    case 'link':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          {gradDefs}
          <path d="M17.5 22.5L22.5 17.5" stroke={stroke} strokeWidth="2.8" strokeLinecap="round" />
          <path d="M14.5 17.5L11 21C8.8 23.2 8.8 26.8 11 29C13.2 31.2 16.8 31.2 19 29L22.5 25.5" stroke={stroke} strokeWidth="2.8" strokeLinecap="round" />
          <path d="M25.5 22.5L29 19C31.2 16.8 31.2 13.2 29 11C26.8 8.8 23.2 8.8 21 11L17.5 14.5" stroke={stroke} strokeWidth="2.8" strokeLinecap="round" />
        </svg>
      );
    case 'macro':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          {gradDefs}
          <rect x="4.5" y="11" width="31" height="18" rx="3" stroke={stroke} strokeWidth="2.4" />
          <path d="M9 16H11.5M14.5 16H17M20 16H22.5M25.5 16H28M30.5 16H31.5M9 20.5H12.5M15.5 20.5H18M21 20.5H23.5M26.5 20.5H31M9.5 24.8H12.5M15.5 24.8H24.5M27.5 24.8H30.5" stroke={stroke} strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      );
    case 'apps':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          {gradDefs}
          <rect x="8" y="8" width="10" height="10" rx="2.2" fill={solidFill} />
          <rect x="22" y="8" width="10" height="10" rx="2.2" fill={solidFill} />
          <rect x="8" y="22" width="10" height="10" rx="2.2" fill={solidFill} />
          <rect x="22" y="22" width="10" height="10" rx="2.2" fill={solidFill} />
        </svg>
      );
    case 'power':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          {gradDefs}
          <path d="M20 7.5V19.5" stroke={stroke} strokeWidth="3.2" strokeLinecap="round" />
          <path d="M13 11.5C9.7 13.9 8 18.2 9 22.7C10.2 28.2 15.1 32 20 32C24.9 32 29.8 28.2 31 22.7C32 18.2 30.3 13.9 27 11.5" stroke={stroke} strokeWidth="3.2" strokeLinecap="round" />
        </svg>
      );
    case 'record':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          {gradDefs}
          <path d="M13.5 12C13 6.5 15.5 4.8 17.5 8L19 12M26.5 12C27 6.5 24.5 4.8 22.5 8L21 12" stroke={stroke} strokeWidth="2.1" strokeLinecap="round" />
          <rect x="7.5" y="12.5" width="25" height="20" rx="3.5" stroke={stroke} strokeWidth="2.2" />
          <path d="M7.5 18.5H32.5" stroke={stroke} strokeWidth="2" />
          <path d="M13 12.5L16 18.5M20 12.5L23 18.5M27 12.5L30 18.5" stroke={stroke} strokeWidth="1.9" />
          <path d="M17.5 21.8L25 25.5L17.5 29.2V21.8Z" stroke={stroke} strokeWidth="2" strokeLinejoin="round" fill="rgba(56,243,255,0.2)" />
        </svg>
      );
    case 'stream':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          {gradDefs}
          <rect x="6" y="9" width="28" height="19.5" rx="3" stroke={stroke} strokeWidth="2.2" />
          <path d="M14.5 32.5H25.5M20 28.5V32.5" stroke={stroke} strokeWidth="2.2" strokeLinecap="round" />
          <path d="M16 14.5C16 11.5 17.4 10.5 18.4 12.6M24 14.5C24 11.5 22.6 10.5 21.6 12.6" stroke={stroke} strokeWidth="1.9" strokeLinecap="round" />
          <rect x="14" y="14.5" width="12" height="9" rx="4.2" stroke={stroke} strokeWidth="2" />
          <circle cx="17.8" cy="18.8" r="1.2" fill={accentCyan} />
          <circle cx="22.2" cy="18.8" r="1.2" fill={accentPink} />
        </svg>
      );
    case 'app':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          {gradDefs}
          <rect x="14" y="8.5" width="19" height="15.5" rx="2.5" stroke={stroke} strokeWidth="2" />
          <rect x="7" y="15" width="19" height="16.5" rx="2.5" fill="#0d0d1f" stroke={stroke} strokeWidth="2.2" />
          <path d="M13.5 20.8C13.5 18.6 14.6 17.6 15.5 19.3M19.5 20.8C19.5 18.6 18.4 17.6 17.5 19.3" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" />
          <rect x="12" y="20.8" width="9" height="6.8" rx="3.2" stroke={stroke} strokeWidth="1.9" />
        </svg>
      );
    case 'image':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          {gradDefs}
          <path d="M14.5 9.5C14.2 5.8 15.8 4.8 17.2 7.2M25.5 9.5C25.8 5.8 24.2 4.8 22.8 7.2" stroke={stroke} strokeWidth="1.9" strokeLinecap="round" />
          <rect x="6" y="10" width="28" height="21.5" rx="3" stroke={stroke} strokeWidth="2.2" />
          <circle cx="27" cy="16.2" r="2.2" stroke={stroke} strokeWidth="1.9" />
          <path d="M8 27.5L15.5 20L21 25.5L25.5 21.2L32 27.5" stroke={stroke} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'hotkey':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          {gradDefs}
          <path d="M14 13.5C13.6 8 15.8 6.4 17.6 9.5M26 13.5C26.4 8 24.2 6.4 22.4 9.5" stroke={stroke} strokeWidth="2" strokeLinecap="round" />
          <rect x="6" y="14" width="28" height="16.5" rx="3" stroke={stroke} strokeWidth="2.2" />
          <path d="M10.5 19.2H13M16 19.2H18.5M21.5 19.2H24M27 19.2H29.5M10.5 24H13M16 24H24M27 24H29.5" stroke={stroke} strokeWidth="2.1" strokeLinecap="round" />
        </svg>
      );
    case 'volume':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          {gradDefs}
          <path d="M14.5 13C14 8.5 15.6 7 17 9.5M21.5 11.5C22 7.2 20.4 5.8 19 8.5" stroke={stroke} strokeWidth="1.9" strokeLinecap="round" />
          <path d="M8.5 16.5H14.5L22.5 10.5V30.5L14.5 24.5H8.5V16.5Z" stroke={stroke} strokeWidth="2.2" strokeLinejoin="round" />
          <path d="M26.5 16C28.5 17.8 28.5 23.2 26.5 25M30.2 13C33.6 16.5 33.6 24.5 30.2 28" stroke={stroke} strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      );
    case 'trash':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          {gradDefs}
          <path d="M15 9.5C14.7 6 16.2 5 17.5 7.2M25 9.5C25.3 6 23.8 5 22.5 7.2" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" />
          <path d="M9 12.5H31M15 12.5V9.5H25V12.5" stroke={stroke} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M11 12.5L13 31.5H27L29 12.5" stroke={stroke} strokeWidth="2.2" strokeLinejoin="round" />
          <rect x="15.5" y="18" width="9" height="7" rx="3.2" stroke={stroke} strokeWidth="1.8" />
        </svg>
      );
  }
}

export function MacroActionTypeIcon({
  type,
  className = 'w-4 h-4',
}: {
  type: MacroActionType;
  className?: string;
}) {
  const sw = 1.9;
  switch (type) {
    case 'keyboard':
      return <Keyboard className={className} strokeWidth={sw} />;
    case 'mouse':
      return <Mouse className={className} strokeWidth={sw} />;
    case 'program':
      return <Monitor className={className} strokeWidth={sw} />;
    case 'file':
      return <FolderOpen className={className} strokeWidth={sw} />;
    case 'website':
      return <Globe className={className} strokeWidth={sw} />;
    case 'text':
      return <Type className={className} strokeWidth={sw} />;
    case 'system':
      return <Volume2 className={className} strokeWidth={sw} />;
    case 'delay':
      return <Clock className={className} strokeWidth={sw} />;
    case 'multi':
      return <Layers className={className} strokeWidth={sw} />;
  }
}

import { useId } from 'react';
import {
  Clock,
  FolderOpen,
  Globe,
  Keyboard,
  Monitor,
  Mouse,
  Type,
  Volume2,
} from 'lucide-react';
import type { MacroActionType, StreamDeckIconId } from '../utils/streamDeckState';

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
}: {
  iconId: StreamDeckIconId;
  customIconDataUrl?: string;
  className?: string;
}) {
  const uid = useId().replace(/:/g, '');
  const neonGrad = `sdb-neon-${uid}`;

  if (customIconDataUrl) {
    return (
      <img
        src={customIconDataUrl}
        alt=""
        className={`${className} object-contain rounded`}
        draggable={false}
      />
    );
  }

  const gradDefs = (
    <defs>
      <linearGradient id={neonGrad} x1="6" y1="6" x2="34" y2="34" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#38f3ff" />
        <stop offset="52%" stopColor="#8be9fd" />
        <stop offset="100%" stopColor="#d966ff" />
      </linearGradient>
    </defs>
  );
  const stroke = `url(#${neonGrad})`;

  switch (iconId) {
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
    case 'audio':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          {gradDefs}
          <path d="M13.5 12C13 6.5 15.5 4.8 17.5 8.5M26.5 12C27 6.5 24.5 4.8 22.5 8.5" stroke={stroke} strokeWidth="2.1" strokeLinecap="round" />
          <path d="M9 24.5V20C9 14 14 10 20 10C26 10 31 14 31 20V24.5" stroke={stroke} strokeWidth="2.2" strokeLinecap="round" />
          <rect x="6.5" y="21" width="5" height="9.5" rx="2.2" stroke={stroke} strokeWidth="2.1" />
          <rect x="28.5" y="21" width="5" height="9.5" rx="2.2" stroke={stroke} strokeWidth="2.1" />
          <path d="M15 24.5V21M18.3 26.5V19M21.6 25.5V20M25 24.5V22" stroke={stroke} strokeWidth="2.1" strokeLinecap="round" />
        </svg>
      );
    case 'game':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          {gradDefs}
          <path d="M14 14.5C13.5 8.5 15.8 6.5 17.8 10M26 14.5C26.5 8.5 24.2 6.5 22.2 10" stroke={stroke} strokeWidth="2.1" strokeLinecap="round" />
          <path d="M12 15.5H28C31.5 15.5 34 19 33.5 24.5C33 28.5 30 30 27.5 28L25 26H15L12.5 28C10 30 7 28.5 6.5 24.5C6 19 8.5 15.5 12 15.5Z" stroke={stroke} strokeWidth="2.2" strokeLinejoin="round" />
          <path d="M13 19V23M11 21H15" stroke={stroke} strokeWidth="2.1" strokeLinecap="round" />
          <circle cx="25.5" cy="20" r="1.4" fill="#38f3ff" />
          <circle cx="28" cy="22.5" r="1.4" fill="#d966ff" />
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
          <circle cx="17.8" cy="18.8" r="1.2" fill="#38f3ff" />
          <circle cx="22.2" cy="18.8" r="1.2" fill="#d966ff" />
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
    case 'folder':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          {gradDefs}
          <path d="M6 12C6 10.3 7.3 9 9 9H15.5L18.5 12H31C32.7 12 34 13.3 34 15V29C34 30.7 32.7 32 31 32H9C7.3 32 6 30.7 6 29V12Z" stroke={stroke} strokeWidth="2.2" strokeLinejoin="round" />
          <path d="M16.5 18.5C16.5 15.8 17.8 14.8 18.8 16.8M23.5 18.5C23.5 15.8 22.2 14.8 21.2 16.8" stroke={stroke} strokeWidth="1.9" strokeLinecap="round" />
          <rect x="14.5" y="18.5" width="11" height="8" rx="3.8" stroke={stroke} strokeWidth="2" />
        </svg>
      );
    case 'web':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          {gradDefs}
          <path d="M15 11.5C14.7 7.2 16.5 5.6 18.2 8.5M25 11.5C25.3 7.2 23.5 5.6 21.8 8.5" stroke={stroke} strokeWidth="2" strokeLinecap="round" />
          <circle cx="20" cy="21" r="10.2" stroke={stroke} strokeWidth="2.2" />
          <ellipse cx="20" cy="21" rx="4.6" ry="10.2" stroke={stroke} strokeWidth="1.9" />
          <path d="M10 21H30" stroke={stroke} strokeWidth="1.9" />
          <path d="M7.5 25.5C14 28.5 26 23.5 32.5 17" stroke={stroke} strokeWidth="1.9" strokeLinecap="round" />
        </svg>
      );
    case 'draw':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          {gradDefs}
          <path d="M13 13.5C12.5 8.5 14.5 7 16.2 10M21 12.5C21.3 8 19.5 6.8 17.8 9.6" stroke={stroke} strokeWidth="1.9" strokeLinecap="round" />
          <path d="M25.5 9.5L30.8 14.8L16 29.5L9.5 30.8L10.8 24.2L25.5 9.5Z" stroke={stroke} strokeWidth="2.2" strokeLinejoin="round" />
          <path d="M22.5 12.5L27.8 17.8" stroke={stroke} strokeWidth="2" />
          <path d="M8.5 33.2C13 31.5 19 32.5 25 32" stroke={stroke} strokeWidth="1.9" strokeLinecap="round" />
        </svg>
      );
    case '3d':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          {gradDefs}
          <path d="M15.5 10.5C15 6.5 16.8 5.2 18.2 7.8M24.5 10.5C25 6.5 23.2 5.2 21.8 7.8" stroke={stroke} strokeWidth="1.9" strokeLinecap="round" />
          <path d="M20 9.5L29 14.5V25.5L20 30.5L11 25.5V14.5L20 9.5Z" stroke={stroke} strokeWidth="2.2" strokeLinejoin="round" />
          <path d="M11 14.5L20 19.5L29 14.5M20 19.5V30.5" stroke={stroke} strokeWidth="2" strokeLinejoin="round" />
          <ellipse cx="20" cy="20.5" rx="14" ry="5.5" transform="rotate(-18 20 20.5)" stroke={stroke} strokeWidth="1.8" />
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
    case 'setting':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          {gradDefs}
          <path d="M13 11.5C12.5 7 14.2 5.5 15.8 8.2M21 11.5C21.5 7 19.8 5.5 18.2 8.2" stroke={stroke} strokeWidth="1.9" strokeLinecap="round" />
          <circle cx="17" cy="20" r="8.5" stroke={stroke} strokeWidth="2.2" strokeDasharray="3.2 2.4" />
          <circle cx="17" cy="20" r="4" stroke={stroke} strokeWidth="1.9" />
          <circle cx="28.5" cy="27" r="4.5" stroke={stroke} strokeWidth="2.1" strokeDasharray="2.5 2" />
          <circle cx="28.5" cy="27" r="1.5" fill="#d966ff" />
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
    case 'macro':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          {gradDefs}
          <path d="M11 11.5C10.5 7.5 12.2 6.2 13.5 8.5M17.5 11.5C18 7.5 16.3 6.2 15 8.5" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" />
          <path d="M10 30.5L23 17.5" stroke={stroke} strokeWidth="2.4" strokeLinecap="round" />
          <path d="M25 8.5L27 13.5L32 14.5L27.5 18L29 23L24.5 20L20 22.5L21.5 17.5L17.5 14L22.5 13.5L25 8.5Z" stroke={stroke} strokeWidth="2" strokeLinejoin="round" />
          <circle cx="13" cy="15.5" r="1.3" fill="#38f3ff" />
          <circle cx="30" cy="26.5" r="1.3" fill="#d966ff" />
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
  }
}

import React from 'react';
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

export function RabbitDeckLogoSvg({ className = 'w-6 h-6' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M11 14C11 7.5 13 4 15 4C16.5 4 17.5 7 17.5 11.5M25 14C25 7.5 23 4 21 4C19.5 4 18.5 7 18.5 11.5"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <rect
        x="7"
        y="12"
        width="22"
        height="18"
        rx="8"
        stroke="currentColor"
        strokeWidth="2.2"
      />
      <circle cx="13.5" cy="20" r="1.7" fill="currentColor" />
      <circle cx="22.5" cy="20" r="1.7" fill="currentColor" />
      <path
        d="M15.5 23.5C16.3 24.5 17.3 24.5 18 23.5C18.7 24.5 19.7 24.5 20.5 23.5"
        stroke="currentColor"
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

  switch (iconId) {
    case 'record':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          <path d="M14 11C14 6.5 16 5 17.5 7.5L19 11M26 11C26 6.5 24 5 22.5 7.5L21 11" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          <rect x="8" y="12" width="24" height="20" rx="3.5" stroke="currentColor" strokeWidth="2.2" />
          <path d="M8 18H32" stroke="currentColor" strokeWidth="2" />
          <path d="M13 12L16 18M20 12L23 18M27 12L30 18" stroke="currentColor" strokeWidth="1.8" />
          <path d="M17.5 21.5L24.5 25L17.5 28.5V21.5Z" fill="currentColor" />
        </svg>
      );
    case 'audio':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          <path d="M14 12C14 7 16 5.5 17.5 8.5M26 12C26 7 24 5.5 22.5 8.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          <path d="M9 24V20C9 14 14 10 20 10C26 10 31 14 31 20V24" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
          <rect x="7" y="21" width="4.5" height="9" rx="2" stroke="currentColor" strokeWidth="2" />
          <rect x="28.5" y="21" width="4.5" height="9" rx="2" stroke="currentColor" strokeWidth="2" />
          <path d="M15 24V21M18.3 26V19M21.6 25V20M25 24V22" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case 'game':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          <path d="M14 13C14 8 16 6.5 17.5 9.5M26 13C26 8 24 6.5 22.5 9.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          <path d="M12 15H28C31.5 15 34 18.5 33.5 24C33 28 30 29.5 27.5 27.5L25 25.5H15L12.5 27.5C10 29.5 7 28 6.5 24C6 18.5 8.5 15 12 15Z" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" />
          <path d="M13 18.5V22.5M11 20.5H15" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          <circle cx="25.5" cy="19.5" r="1.2" fill="currentColor" />
          <circle cx="28" cy="22" r="1.2" fill="currentColor" />
        </svg>
      );
    case 'stream':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          <rect x="6" y="9" width="28" height="19" rx="3" stroke="currentColor" strokeWidth="2.2" />
          <path d="M15 32H25M20 28V32" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M16 14C16 11.8 17.2 11 18 12.6M24 14C24 11.8 22.8 11 22 12.6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <rect x="14.5" y="14" width="11" height="8.5" rx="4" stroke="currentColor" strokeWidth="1.8" />
          <circle cx="18" cy="18" r="1" fill="currentColor" />
          <circle cx="22" cy="18" r="1" fill="currentColor" />
        </svg>
      );
    case 'app':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          <rect x="14" y="9" width="18" height="15" rx="2.5" stroke="currentColor" strokeWidth="2" />
          <rect x="8" y="15" width="18" height="16" rx="2.5" fill="#0d1021" stroke="currentColor" strokeWidth="2.2" />
          <path d="M14 20.5C14 18.8 15 18 15.8 19.3M20 20.5C20 18.8 19 18 18.2 19.3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          <rect x="12.5" y="20.5" width="9" height="6.5" rx="3" stroke="currentColor" strokeWidth="1.7" />
        </svg>
      );
    case 'folder':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          <path d="M6 12C6 10.3 7.3 9 9 9H15.5L18.5 12H31C32.7 12 34 13.3 34 15V29C34 30.7 32.7 32 31 32H9C7.3 32 6 30.7 6 29V12Z" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" />
          <path d="M16.5 18.5C16.5 16.5 17.7 15.5 18.5 17M23.5 18.5C23.5 16.5 22.3 15.5 21.5 17" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <rect x="15" y="18.5" width="10" height="7.5" rx="3.5" stroke="currentColor" strokeWidth="1.8" />
        </svg>
      );
    case 'web':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          <path d="M15 11.5C15 7.5 16.5 6 18 8.5M25 11.5C25 7.5 23.5 6 22 8.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="20" cy="21" r="10" stroke="currentColor" strokeWidth="2.2" />
          <ellipse cx="20" cy="21" rx="4.5" ry="10" stroke="currentColor" strokeWidth="1.8" />
          <path d="M10.5 21H29.5" stroke="currentColor" strokeWidth="1.8" />
          <path d="M8 25C14 28 26 23 32 17" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    case 'draw':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          <path d="M25.5 9.5L30.5 14.5L16 29L10 30L11 24L25.5 9.5Z" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" />
          <path d="M22.5 12.5L27.5 17.5" stroke="currentColor" strokeWidth="2" />
          <path d="M9 32.5C13 31 18 32 23 31.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
      );
    case '3d':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          <path d="M20 9L29 14V25L20 30L11 25V14L20 9Z" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" />
          <path d="M11 14L20 19L29 14M20 19V30" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
          <ellipse cx="20" cy="20" rx="14" ry="5.5" transform="rotate(-18 20 20)" stroke="currentColor" strokeWidth="1.8" />
        </svg>
      );
    case 'image':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          <rect x="6" y="9" width="28" height="22" rx="3" stroke="currentColor" strokeWidth="2.2" />
          <circle cx="27" cy="15.5" r="2.2" stroke="currentColor" strokeWidth="1.8" />
          <path d="M8 27L15.5 19.5L21 25L25.5 21L32 27" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'setting':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          <circle cx="17" cy="19" r="8.5" stroke="currentColor" strokeWidth="2.2" strokeDasharray="3 2.5" />
          <circle cx="17" cy="19" r="4" stroke="currentColor" strokeWidth="1.8" />
          <circle cx="28.5" cy="26.5" r="4.5" stroke="currentColor" strokeWidth="2" strokeDasharray="2.5 2" />
          <circle cx="28.5" cy="26.5" r="1.5" fill="currentColor" />
        </svg>
      );
    case 'hotkey':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          <path d="M14 13C14 8.5 16 7 17.5 9.5M26 13C26 8.5 24 7 22.5 9.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <rect x="6" y="14" width="28" height="16" rx="3" stroke="currentColor" strokeWidth="2.2" />
          <path d="M10.5 19H13M16 19H18.5M21.5 19H24M27 19H29.5M10.5 23.5H13M16 23.5H24M27 23.5H29.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case 'macro':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          <path d="M10 30L23 17" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
          <path d="M25 8L27 13L32 14L27.5 17.5L29 22.5L24.5 19.5L20 22L21.5 17L17.5 13.5L22.5 13L25 8Z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
          <circle cx="13" cy="14" r="1.2" fill="currentColor" />
          <circle cx="30" cy="26" r="1.2" fill="currentColor" />
        </svg>
      );
    case 'volume':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          <path d="M9 16H15L23 10V30L15 24H9V16Z" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" />
          <path d="M27 15.5C28.8 17.2 28.8 22.8 27 24.5M30.5 12.5C33.8 16 33.8 24 30.5 27.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      );
    case 'trash':
      return (
        <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
          <path d="M9 12H31M15 12V9H25V12" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M11 12L13 31H27L29 12" stroke="currentColor" strokeWidth="2.2" strokeLinejoin="round" />
          <rect x="15.5" y="17.5" width="9" height="7" rx="3" stroke="currentColor" strokeWidth="1.6" />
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
  switch (type) {
    case 'keyboard':
      return <Keyboard className={className} />;
    case 'mouse':
      return <Mouse className={className} />;
    case 'program':
      return <Monitor className={className} />;
    case 'file':
      return <FolderOpen className={className} />;
    case 'website':
      return <Globe className={className} />;
    case 'text':
      return <Type className={className} />;
    case 'system':
      return <Volume2 className={className} />;
    case 'delay':
      return <Clock className={className} />;
  }
}

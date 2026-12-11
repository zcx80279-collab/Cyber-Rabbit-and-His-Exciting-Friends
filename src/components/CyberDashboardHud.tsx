import React from 'react';
import { useGenre } from '../context/GenreContext';

/**
 * Neon Cyberpunk HUD SVG Assets & Icons for OMNIS_CORE Main Dashboard
 * Matches the purple / magenta / cyan neon HUD design specification.
 */

const NeonBunnyHudCenterView: React.FC<{ className?: string }> = ({ className = 'w-44 h-44' }) => (
  <svg
    viewBox="0 0 240 240"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
  >
    <defs>
      <filter id="bunnyNeonGlow" x="-30%" y="-30%" width="160%" height="160%">
        <feGaussianBlur stdDeviation="4" result="blur1" />
        <feGaussianBlur stdDeviation="9" result="blur2" />
        <feMerge>
          <feMergeNode in="blur2" />
          <feMergeNode in="blur1" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>
      <filter id="hudRingGlow" x="-20%" y="-20%" width="140%" height="140%">
        <feGaussianBlur stdDeviation="2" result="blur" />
        <feMerge>
          <feMergeNode in="blur" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>
      <linearGradient id="pinkPurpleGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#ff7af6" />
        <stop offset="50%" stopColor="#d946ef" />
        <stop offset="100%" stopColor="#9333ea" />
      </linearGradient>
    </defs>

    {/* Outer HUD Target Ring & Ticks */}
    <g filter="url(#hudRingGlow)" opacity="0.85">
      {/* Outer thin circle (천천히 시계방향 회전) */}
      <circle
        cx="120"
        cy="132"
        r="86"
        stroke="#a855f7"
        strokeWidth="1.2"
        strokeDasharray="18 8 4 8 42 10"
        className="cyber-ring-outer"
      />
      {/* Second segmented ring (천천히 반시계방향 회전) */}
      <circle
        cx="120"
        cy="132"
        r="78"
        stroke="#d946ef"
        strokeWidth="1.8"
        strokeDasharray="55 25 35 20"
        className="cyber-ring-inner"
      />
      {/* Inner tech ring */}
      <circle
        cx="120"
        cy="132"
        r="68"
        stroke="#c026d3"
        strokeWidth="1"
        strokeOpacity="0.6"
        className="cyber-ring-outer"
      />
      {/* Horizontal & Vertical HUD axis ticks */}
      <line x1="22" y1="132" x2="40" y2="132" stroke="#e879f9" strokeWidth="1.5" />
      <line x1="200" y1="132" x2="218" y2="132" stroke="#e879f9" strokeWidth="1.5" />
      <line x1="120" y1="208" x2="120" y2="224" stroke="#e879f9" strokeWidth="1.5" />

      {/* Diagonal corner markers */}
      <polygon points="48,72 56,75 51,81" fill="#f472b6" />
      <polygon points="192,72 184,75 189,81" fill="#f472b6" />
      <polygon points="48,192 56,189 51,183" fill="#a855f7" />
      <polygon points="192,192 184,189 189,183" fill="#a855f7" />

      {/* Bottom arc accent */}
      <path
        d="M 68 198 A 84 84 0 0 0 172 198"
        stroke="#f472b6"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </g>

    {/* Neon Bunny Silhouette (토끼 캐릭터는 제자리 고정, 은은한 네온 발광 애니메이션 적용) */}
    <g filter="url(#bunnyNeonGlow)" className="cyber-bunny-glow">
      <path
        d="M 92 104
           C 83 78, 78 36, 93 34
           C 106 32, 111 72, 110 98
           Q 120 96, 130 98
           C 129 72, 134 32, 147 34
           C 162 36, 157 78, 148 104
           C 168 116, 176 138, 172 158
           C 168 178, 148 188, 120 188
           C 92 188, 72 178, 68 158
           C 64 138, 72 116, 92 104 Z"
        stroke="url(#pinkPurpleGrad)"
        strokeWidth="6.5"
        strokeLinejoin="round"
        strokeLinecap="round"
        fill="#120624"
        fillOpacity="0.65"
      />
      {/* Bright White-Pink Core Outline */}
      <path
        d="M 92 104
           C 83 78, 78 36, 93 34
           C 106 32, 111 72, 110 98
           Q 120 96, 130 98
           C 129 72, 134 32, 147 34
           C 162 36, 157 78, 148 104
           C 168 116, 176 138, 172 158
           C 168 178, 148 188, 120 188
           C 92 188, 72 178, 68 158
           C 64 138, 72 116, 92 104 Z"
        stroke="#ffd6ff"
        strokeWidth="2.2"
        strokeLinejoin="round"
        strokeLinecap="round"
        fill="none"
      />

      {/* Left X Eye */}
      <g stroke="#ffd6ff" strokeWidth="3.5" strokeLinecap="round">
        <line x1="88" y1="142" x2="100" y2="154" />
        <line x1="100" y1="142" x2="88" y2="154" />
      </g>

      {/* Right X Eye */}
      <g stroke="#ffd6ff" strokeWidth="3.5" strokeLinecap="round">
        <line x1="140" y1="142" x2="152" y2="154" />
        <line x1="152" y1="142" x2="140" y2="154" />
      </g>

      {/* Cute Bunny Mouth (ㅅ/ω) */}
      <path
        d="M 113 163 Q 117 167, 120 161 Q 123 167, 127 163"
        stroke="#ffd6ff"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </g>
  </svg>
);

const NeonMiniBunnyCornerView: React.FC<{ className?: string }> = ({ className = 'w-14 h-14' }) => (
  <svg
    viewBox="0 0 120 120"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
  >
    <defs>
      <filter id="miniBunnyGlow" x="-25%" y="-25%" width="150%" height="150%">
        <feGaussianBlur stdDeviation="3" result="blur" />
        <feMerge>
          <feMergeNode in="blur" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>
    </defs>
    {/* 우측 하단 작은 토끼: 제자리 고정 및 은은한 네온 밝기 변화 애니메이션 */}
    <g filter="url(#miniBunnyGlow)" className="cyber-mini-bunny-glow">
      <path
        d="M 40 52
           C 34 32, 32 10, 42 10
           C 51 10, 54 32, 53 48
           Q 60 47, 67 48
           C 66 32, 69 10, 78 10
           C 88 10, 86 32, 80 52
           C 95 60, 100 76, 97 90
           C 94 104, 80 110, 60 110
           C 40 110, 26 104, 23 90
           C 20 76, 25 60, 40 52 Z"
        stroke="#e879f9"
        strokeWidth="4.5"
        fill="#120722"
        fillOpacity="0.85"
      />
      <path
        d="M 40 52
           C 34 32, 32 10, 42 10
           C 51 10, 54 32, 53 48
           Q 60 47, 67 48
           C 66 32, 69 10, 78 10
           C 88 10, 86 32, 80 52
           C 95 60, 100 76, 97 90
           C 94 104, 80 110, 60 110
           C 40 110, 26 104, 23 90
           C 20 76, 25 60, 40 52 Z"
        stroke="#fae8ff"
        strokeWidth="1.6"
        fill="none"
      />
      {/* Left X eye */}
      <line x1="38" y1="78" x2="46" y2="86" stroke="#fae8ff" strokeWidth="2.5" strokeLinecap="round" />
      <line x1="46" y1="78" x2="38" y2="86" stroke="#fae8ff" strokeWidth="2.5" strokeLinecap="round" />
      {/* Right X eye */}
      <line x1="74" y1="78" x2="82" y2="86" stroke="#fae8ff" strokeWidth="2.5" strokeLinecap="round" />
      <line x1="82" y1="78" x2="74" y2="86" stroke="#fae8ff" strokeWidth="2.5" strokeLinecap="round" />
      {/* Mouth */}
      <path d="M 55 92 Q 58 95, 60 90 Q 62 95, 65 92" stroke="#fae8ff" strokeWidth="2.2" strokeLinecap="round" fill="none" />
    </g>
  </svg>
);

const NeonEcgWaveformView: React.FC<{ className?: string }> = ({ className = 'w-full h-12' }) => (
  <svg
    viewBox="0 0 220 54"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    preserveAspectRatio="none"
  >
    <defs>
      <filter id="ecgGlow" x="-20%" y="-30%" width="140%" height="160%">
        <feGaussianBlur stdDeviation="2.5" result="blur" />
        <feMerge>
          <feMergeNode in="blur" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>
    </defs>
    {/* 기본 파형 (모양 및 색상 유지) */}
    <g filter="url(#ecgGlow)" opacity="0.5">
      <path
        d="M 8 28 L 64 28 L 72 20 L 79 35 L 86 24 L 93 46 L 102 6 L 110 38 L 117 22 L 123 28 L 136 28 L 143 18 L 150 33 L 156 28 L 212 28"
        stroke="#d946ef"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M 8 28 L 64 28 L 72 20 L 79 35 L 86 24 L 93 46 L 102 6 L 110 38 L 117 22 L 123 28 L 136 28 L 143 18 L 150 33 L 156 28 L 212 28"
        stroke="#fae8ff"
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </g>
    {/* 심전도 모니터처럼 왼쪽에서 오른쪽으로 진행하는 발광 파형 애니메이션 오버레이 */}
    <path
      d="M 8 28 L 64 28 L 72 20 L 79 35 L 86 24 L 93 46 L 102 6 L 110 38 L 117 22 L 123 28 L 136 28 L 143 18 L 150 33 L 156 28 L 212 28"
      stroke="#ffffff"
      strokeWidth="3.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="cyber-ecg-scan-pulse pointer-events-none"
      strokeDasharray="220"
      strokeDashoffset="220"
      style={{ filter: 'drop-shadow(0 0 5px #00f3ff) drop-shadow(0 0 10px #ff7af6)' }}
    />
  </svg>
);

const NeonSakuraFlowerView: React.FC<{ className?: string }> = ({ className = 'w-8 h-8' }) => (
  <svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" className={className}>
    <defs>
      <filter id="sakuraGlow" x="-30%" y="-30%" width="160%" height="160%">
        <feGaussianBlur stdDeviation="2.5" result="blur" />
        <feMerge>
          <feMergeNode in="blur" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>
      <radialGradient id="sakuraGrad" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stopColor="#ffffff" />
        <stop offset="45%" stopColor="#f9a8d4" />
        <stop offset="100%" stopColor="#ec4899" />
      </radialGradient>
    </defs>
    <g filter="url(#sakuraGlow)">
      {[0, 72, 144, 216, 288].map((deg) => (
        <path
          key={deg}
          d="M 32 30 C 24 18, 22 8, 29 5 L 32 9 L 35 5 C 42 8, 40 18, 32 30 Z"
          fill="url(#sakuraGrad)"
          fillOpacity="0.9"
          stroke="#fbcfe8"
          strokeWidth="1"
          transform={`rotate(${deg} 32 32)`}
        />
      ))}
      <circle cx="32" cy="32" r="4" fill="#fff1f2" />
    </g>
  </svg>
);

/**
 * 6 Vertical Folder Neon Icons (exact match to design mockup)
 * 1. 갤러리 (Gallery - Picture with mountains & sun)
 * 2. 자료수집 (Data Collection - Cyber Folder)
 * 3. 서브보드 (Sub-board - Stacked Isometric Layers)
 * 4. 아카이브 (Archive - 3D Isometric Cube)
 * 5. 설정집 (Settings/Lorebook - Cyber Cog/Gear)
 * 6. 미분류 (Unclassified - Storage Chest/Archive Box)
 */
const FolderNeonIconView: React.FC<{
  kind: 'gallery' | 'collection' | 'subboard' | 'archive' | 'lorebook' | 'unclassified';
  className?: string;
}> = ({ kind, className = 'w-8 h-8' }) => {
  const glowId = React.useId();
  return (
    <svg
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      preserveAspectRatio="xMidYMid meet"
      className={className}
      style={{ width: '100%', height: '100%', display: 'block', flexShrink: 0 }}
    >
      <defs>
        <filter id={`folderIconGlow-${glowId}`} x="-25%" y="-25%" width="150%" height="150%">
          <feGaussianBlur stdDeviation="1.8" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>
      <g filter={`url(#folderIconGlow-${glowId})`} stroke="#f5d0fe" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        {kind === 'gallery' && (
          <>
            <rect x="7" y="10" width="34" height="28" rx="4" stroke="#e879f9" strokeWidth="2.6" />
            <rect x="7" y="10" width="34" height="28" rx="4" stroke="#fae8ff" strokeWidth="1.2" />
            <circle cx="31" cy="18.5" r="3" stroke="#fae8ff" strokeWidth="2.2" />
            <path d="M 9 34 L 19 22 L 28 31 L 33 26 L 39 34" stroke="#e879f9" strokeWidth="2.6" />
            <path d="M 9 34 L 19 22 L 28 31 L 33 26 L 39 34" stroke="#fae8ff" strokeWidth="1.2" />
          </>
        )}

        {kind === 'collection' && (
          <>
            <path
              d="M 7 15 C 7 13.3 8.3 12 10 12 H 19 L 23 16.5 H 38 C 39.7 16.5 41 17.8 41 19.5 V 34 C 41 35.7 39.7 37 38 37 H 10 C 8.3 37 7 35.7 7 34 V 15 Z"
              stroke="#e879f9"
              strokeWidth="2.6"
            />
            <path
              d="M 7 21 H 41"
              stroke="#e879f9"
              strokeWidth="2.2"
            />
            <path
              d="M 7 15 C 7 13.3 8.3 12 10 12 H 19 L 23 16.5 H 38 C 39.7 16.5 41 17.8 41 19.5 V 34 C 41 35.7 39.7 37 38 37 H 10 C 8.3 37 7 35.7 7 34 V 15 Z"
              stroke="#fae8ff"
              strokeWidth="1.2"
            />
          </>
        )}

        {kind === 'subboard' && (
          <>
            {/* Top diamond */}
            <polygon points="24,10 40,18 24,26 8,18" stroke="#e879f9" strokeWidth="2.6" />
            <polygon points="24,10 40,18 24,26 8,18" stroke="#fae8ff" strokeWidth="1.2" />
            {/* Middle layer */}
            <polyline points="8,24 24,32 40,24" stroke="#e879f9" strokeWidth="2.6" />
            <polyline points="8,24 24,32 40,24" stroke="#fae8ff" strokeWidth="1.2" />
            {/* Bottom layer */}
            <polyline points="8,30 24,38 40,30" stroke="#e879f9" strokeWidth="2.6" />
            <polyline points="8,30 24,38 40,30" stroke="#fae8ff" strokeWidth="1.2" />
          </>
        )}

        {kind === 'archive' && (
          <>
            {/* 3D Isometric Cube */}
            <polygon
              points="24,8 39,16.5 39,33.5 24,42 9,33.5 9,16.5"
              stroke="#e879f9"
              strokeWidth="2.6"
            />
            <polyline points="9,16.5 24,25 39,16.5" stroke="#e879f9" strokeWidth="2.6" />
            <line x1="24" y1="25" x2="24" y2="42" stroke="#e879f9" strokeWidth="2.6" />
            <polygon
              points="24,8 39,16.5 39,33.5 24,42 9,33.5 9,16.5"
              stroke="#fae8ff"
              strokeWidth="1.2"
            />
            <polyline points="9,16.5 24,25 39,16.5" stroke="#fae8ff" strokeWidth="1.2" />
            <line x1="24" y1="25" x2="24" y2="42" stroke="#fae8ff" strokeWidth="1.2" />
          </>
        )}

        {kind === 'lorebook' && (
          <>
            {/* Cyber Gear / Cogwheel */}
            <path
              d="M 21.5 8 H 26.5 L 27.6 11.8 C 29 12.3 30.3 13.1 31.4 14.1 L 35.1 12.8 L 38.6 16.3 L 37.3 20 C 38.3 21.1 39.1 22.4 39.6 23.8 L 43.4 24.9 V 29.9 L 39.6 31 C 39.1 32.4 38.3 33.7 37.3 34.8 L 38.6 38.5 L 35.1 42 L 31.4 40.7 C 30.3 41.7 29 42.5 27.6 43 L 26.5 46.8 H 21.5 L 20.4 43 C 19 42.5 17.7 41.7 16.6 40.7 L 12.9 42 L 9.4 38.5 L 10.7 34.8 C 9.7 33.7 8.9 32.4 8.4 31 L 4.6 29.9 V 24.9 L 8.4 23.8 C 8.9 22.4 9.7 21.1 10.7 20 L 9.4 16.3 L 12.9 12.8 L 16.6 14.1 C 17.7 13.1 19 12.3 20.4 11.8 L 21.5 8 Z"
              transform="translate(0, -3.4) scale(1)"
              stroke="#e879f9"
              strokeWidth="2.3"
            />
            <circle cx="24" cy="24" r="6.5" stroke="#fae8ff" strokeWidth="2" />
            <circle cx="24" cy="24" r="3" stroke="#e879f9" strokeWidth="1.5" />
          </>
        )}

        {kind === 'unclassified' && (
          <>
            {/* Note / Notebook Icon */}
            <path d="M 12 8 H 36 V 40 H 12 Z" stroke="#e879f9" strokeWidth="2.6" />
            <path d="M 16 8 V 40 M 20 8 V 40 M 24 8 V 40 M 28 8 V 40 M 32 8 V 40" stroke="#e879f9" strokeWidth="1.2" strokeOpacity="0.5" />
            <path d="M 12 12 H 36 M 12 18 H 36 M 12 24 H 36 M 12 30 H 36 M 12 36 H 36" stroke="#fae8ff" strokeWidth="1" strokeOpacity="0.6" />
            <rect x="12" y="8" width="24" height="32" rx="2" stroke="#fae8ff" strokeWidth="1.2" />
          </>
        )}
      </g>
    </svg>
  );
};

export const NeonBunnyHudCenter = React.memo(NeonBunnyHudCenterView);
export const NeonMiniBunnyCorner = React.memo(NeonMiniBunnyCornerView);
export const NeonEcgWaveform = React.memo(NeonEcgWaveformView);
export const NeonSakuraFlower = React.memo(NeonSakuraFlowerView);
export const FolderNeonIcon = React.memo(FolderNeonIconView);

export const GenreSelector: React.FC<{className?: string}> = ({ className }) => {
  const { genre, setGenre } = useGenre();
  return (
    <div className={`flex gap-2 ${className}`}>
      {(['SF', 'FANTASY', 'ROMANCE_FANTASY'] as const).map(g => (
        <button key={g} type="button" className={`px-3 py-1 text-xs border ${genre === g ? 'border-pink-500 text-pink-500' : 'border-purple-800 text-purple-400'}`} onClick={() => setGenre(g)}>
          {g === 'SF' ? 'SF' : g === 'FANTASY' ? '판타지' : '로판'}
        </button>
      ))}
    </div>
  );
};

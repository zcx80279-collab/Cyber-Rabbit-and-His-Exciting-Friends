import React from 'react';

/**
 * Top-left Mecha Cyber-Bunny Head + Ears + Angled 'X' Plate
 * Replicates the iconic top-left ornament from the reference screenshot.
 */
export const MechaBunnyCrest: React.FC = () => {
  return (
    <div className="relative select-none pointer-events-none flex items-end">
      <svg
        width="250"
        height="112"
        viewBox="0 0 250 112"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="overflow-visible drop-shadow-[0_0_10px_rgba(57,255,20,0.35)]"
      >
        <defs>
          <linearGradient id="earGreen" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#9eff6e" />
            <stop offset="50%" stopColor="#46ff24" />
            <stop offset="100%" stopColor="#1ca828" />
          </linearGradient>
          <linearGradient id="metalWhite" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="70%" stopColor="#d9e4ec" />
            <stop offset="100%" stopColor="#94a8b8" />
          </linearGradient>
          <linearGradient id="visorDark" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#1e352f" />
            <stop offset="100%" stopColor="#0b1614" />
          </linearGradient>
        </defs>

        {/* Left Shoulder Green Frame Extension */}
        <path
          d="M2 76 L26 60 L195 60 L225 94 L2 94 Z"
          fill="#0c1517"
          stroke="#4aff2b"
          strokeWidth="2"
        />
        {/* Leftmost Angled Green Armor Wing */}
        <path
          d="M0 78 L18 60 L44 60 L30 74 L14 96 L0 96 Z"
          fill="url(#earGreen)"
          stroke="#0a1014"
          strokeWidth="2"
        />

        {/* LEFT RABBIT EAR */}
        <g>
          {/* Outer Metallic Ear Shell */}
          <path
            d="M66 64 C52 44, 42 18, 45 6 C48 -2, 58 2, 69 16 C79 30, 86 48, 88 60 Z"
            fill="url(#metalWhite)"
            stroke="#111a1e"
            strokeWidth="2.5"
          />
          {/* Inner Neon Green Ear Blade */}
          <path
            d="M69 57 C58 40, 50 20, 52 12 C54 7, 61 11, 69 23 C76 34, 81 47, 83 56 Z"
            fill="url(#earGreen)"
            stroke="#173a22"
            strokeWidth="1.5"
          />
          {/* Ear Highlight Strip */}
          <path
            d="M55 16 C59 24, 65 36, 70 48"
            stroke="#d8ffca"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </g>

        {/* RIGHT RABBIT EAR */}
        <g>
          {/* Outer Metallic Ear Shell */}
          <path
            d="M126 64 C140 44, 150 18, 147 6 C144 -2, 134 2, 123 16 C113 30, 106 48, 104 60 Z"
            fill="url(#metalWhite)"
            stroke="#111a1e"
            strokeWidth="2.5"
          />
          {/* Inner Neon Green Ear Blade */}
          <path
            d="M123 57 C134 40, 142 20, 140 12 C138 7, 131 11, 123 23 C116 34, 111 47, 109 56 Z"
            fill="url(#earGreen)"
            stroke="#173a22"
            strokeWidth="1.5"
          />
          {/* Ear Highlight Strip */}
          <path
            d="M137 16 C133 24, 127 36, 122 48"
            stroke="#d8ffca"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </g>

        {/* Mechanical Side Pods / Cheek Cables */}
        <path
          d="M32 94 L42 68 L64 66 L58 94 Z"
          fill="url(#metalWhite)"
          stroke="#0e171b"
          strokeWidth="2.2"
        />
        <circle cx="48" cy="83" r="4.5" fill="#17242a" stroke="#0e171b" strokeWidth="1.5" />

        <path
          d="M160 94 L150 68 L128 66 L134 94 Z"
          fill="url(#metalWhite)"
          stroke="#0e171b"
          strokeWidth="2.2"
        />
        <circle cx="144" cy="83" r="4.5" fill="#17242a" stroke="#0e171b" strokeWidth="1.5" />

        {/* Bunny Helmet Outer Dome */}
        <path
          d="M54 94 C54 64, 72 52, 96 52 C120 52, 138 64, 138 94 Z"
          fill="url(#metalWhite)"
          stroke="#0f181c"
          strokeWidth="2.5"
        />

        {/* Neon Green Forehead & Cheek Trim Ring */}
        <path
          d="M62 94 C62 70, 76 59, 96 59 C116 59, 130 70, 130 94"
          fill="none"
          stroke="url(#earGreen)"
          strokeWidth="5.5"
        />
        {/* Forehead White Center Notch */}
        <rect x="91" y="55" width="10" height="8" rx="1.5" fill="#ffffff" stroke="#101a1e" strokeWidth="1.5" />

        {/* Dark Visor Face Screen */}
        <path
          d="M66 94 C66 74, 78 64, 96 64 C114 64, 126 74, 126 94 Z"
          fill="url(#visorDark)"
          stroke="#10231d"
          strokeWidth="2"
        />

        {/* Visor Glowing 'x   x' Eyes */}
        <g stroke="#59ff3a" strokeWidth="2.2" strokeLinecap="round">
          {/* Left X Eye */}
          <line x1="79" y1="79" x2="86" y2="86" />
          <line x1="86" y1="79" x2="79" y2="86" />
          {/* Right X Eye */}
          <line x1="106" y1="79" x2="113" y2="86" />
          <line x1="113" y1="79" x2="106" y2="86" />
        </g>

        {/* Right Angled Silver-White 'X' Badge Plate */}
        <path
          d="M158 94 L148 73 L176 73 L182 78 L212 78 L228 94 Z"
          fill="url(#metalWhite)"
          stroke="#0d1518"
          strokeWidth="2.2"
        />
        {/* Stylized 'X' mark on the plate */}
        <g stroke="#11191d" strokeWidth="2.8" strokeLinecap="square">
          <line x1="186" y1="81" x2="196" y2="91" />
          <line x1="196" y1="81" x2="186" y2="91" />
        </g>
        <rect x="203" y="88" width="4" height="4" fill="#11191d" />
      </svg>
    </div>
  );
};

/**
 * Tilted Orange & Neon-Green Carrot Slider Thumb Icon
 */
export const CarrotSliderThumb: React.FC<{ className?: string }> = ({ className = '' }) => (
  <svg
    width="26"
    height="26"
    viewBox="0 0 28 28"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={`drop-shadow-[0_0_6px_rgba(255,136,0,0.75)] ${className}`}
  >
    {/* Carrot Green Leaves (Top Right) */}
    <path
      d="M18 9 C19 4, 23 3, 24 5 C22 7, 20 8, 18 9 Z"
      fill="#4eff38"
      stroke="#0c1b12"
      strokeWidth="1"
    />
    <path
      d="M19 10 C22 7, 26 8, 25 11 C23 11, 21 11, 19 10 Z"
      fill="#32db23"
      stroke="#0c1b12"
      strokeWidth="1"
    />
    <path
      d="M17 8 C15 4, 18 1, 20 4 C19 6, 18 7, 17 8 Z"
      fill="#7dff6b"
      stroke="#0c1b12"
      strokeWidth="1"
    />
    {/* Orange Carrot Body (Tilted 45deg) */}
    <path
      d="M15.5 7.5 C17.8 6.8, 20.8 9.8, 19.5 12.2 L9.5 22.5 C7.5 24.2, 5.2 22.2, 6.8 20.0 L15.5 7.5 Z"
      fill="#ff7b1c"
      stroke="#1b0e05"
      strokeWidth="1.4"
    />
    {/* Carrot Ridges */}
    <path d="M14 11 L16.5 13" stroke="#ffb36b" strokeWidth="1.2" strokeLinecap="round" />
    <path d="M11.5 14.5 L14 16.5" stroke="#cc4e00" strokeWidth="1.2" strokeLinecap="round" />
    <path d="M9 18 L11 19.5" stroke="#ffb36b" strokeWidth="1.1" strokeLinecap="round" />
  </svg>
);

/**
 * Neon Green Horizontal Carrot Icon (Left of Play Button in Music Player)
 */
export const NeonCarrotControlIcon: React.FC<{ active?: boolean }> = ({ active }) => (
  <svg
    width="26"
    height="18"
    viewBox="0 0 28 18"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={`transition-transform duration-150 ${
      active ? 'scale-110 drop-shadow-[0_0_8px_#4eff38]' : 'opacity-85 hover:opacity-100'
    }`}
  >
    {/* Carrot Body pointing left-down */}
    <path
      d="M19 6 C21 6, 22 10, 19 12 L5 13.5 C2.5 13.5, 2.5 10.5, 5 9.5 L19 6 Z"
      fill="#59ff3a"
    />
    {/* Leaves on right */}
    <path d="M20 7.5 C23 4.5, 26 5, 25 7.5 C23.5 8, 21.5 8, 20 7.5 Z" fill="#59ff3a" />
    <path d="M20.5 9.5 C23.5 9, 26.5 10.5, 25 12.5 C23 12, 21.5 11, 20.5 9.5 Z" fill="#59ff3a" />
  </svg>
);

/**
 * Neon Green Sprout / Paw Shuffle Icon (Right of Play Button in Music Player)
 */
export const NeonSproutControlIcon: React.FC<{ active?: boolean }> = ({ active }) => (
  <svg
    width="24"
    height="20"
    viewBox="0 0 24 20"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={`transition-transform duration-150 ${
      active ? 'scale-110 drop-shadow-[0_0_8px_#4eff38]' : 'opacity-85 hover:opacity-100'
    }`}
  >
    {/* Main droplet/pad */}
    <ellipse cx="14" cy="13.5" rx="4.8" ry="3.4" transform="rotate(-15 14 13.5)" fill="#49e635" />
    {/* Two small upper leaves/toes */}
    <ellipse cx="8.5" cy="7.5" rx="2.2" ry="1.4" transform="rotate(-35 8.5 7.5)" fill="#59ff3a" />
    <ellipse cx="14" cy="6" rx="1.6" ry="2.6" transform="rotate(15 14 6)" fill="#59ff3a" />
  </svg>
);

/**
 * Cute Glowing Neon Green Bunny Outline Icon (Top-Right Outside Frame)
 */
export const FloatingNeonBunnyBadge: React.FC<{ onClick?: () => void }> = ({ onClick }) => (
  <button
    type="button"
    onClick={onClick}
    title="Omnis Bunny HUD Assistant"
    className="group relative flex items-center justify-center w-11 h-11 rounded-full transition-transform duration-150 hover:scale-105 focus:outline-none"
  >
    <svg
      width="40"
      height="42"
      viewBox="0 0 40 42"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="drop-shadow-[0_0_8px_rgba(78,255,56,0.8)]"
    >
      {/* Left Ear */}
      <path
        d="M13 18 C10 10, 9 3, 12 2 C15 1, 17 8, 17 16"
        stroke="#62ff47"
        strokeWidth="2.5"
        strokeLinecap="round"
        fill="#102418"
        fillOpacity="0.4"
      />
      {/* Right Ear */}
      <path
        d="M27 18 C30 10, 31 3, 28 2 C25 1, 23 8, 23 16"
        stroke="#62ff47"
        strokeWidth="2.5"
        strokeLinecap="round"
        fill="#102418"
        fillOpacity="0.4"
      />
      {/* Bunny Head */}
      <ellipse
        cx="20"
        cy="26"
        rx="12"
        ry="10.5"
        fill="#0d1d14"
        fillOpacity="0.65"
        stroke="#62ff47"
        strokeWidth="2.5"
      />
      {/* Cute Eyes */}
      <circle cx="15.5" cy="25.5" r="1.5" fill="#7dff66" />
      <circle cx="24.5" cy="25.5" r="1.5" fill="#7dff66" />
      {/* Cute Mouth */}
      <path
        d="M18.5 28.5 Q20 30 21.5 28.5"
        stroke="#7dff66"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  </button>
);

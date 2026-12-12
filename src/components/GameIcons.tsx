interface GameIconProps {
  gameId: string;
  shortName: string;
  accentColor: string;
  className?: string;
}

/**
 * High-contrast vector game launcher emblems for Sidebar & Hub cards.
 * Uses pure crisp SVG geometry so icons remain razor-sharp at any DPI and never fail to load.
 */
export function GameIcon({
  gameId,
  shortName,
  accentColor,
  className = 'h-5 w-5',
}: GameIconProps) {
  if (gameId === 'lol') {
    return (
      <svg
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`${className} shrink-0`}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="lol-crest-bg" x1="2" y1="2" x2="30" y2="30" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#0E2A3A" />
            <stop offset="100%" stopColor="#07131E" />
          </linearGradient>
          <linearGradient id="lol-crest-gold" x1="6" y1="4" x2="26" y2="28" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#F5D98C" />
            <stop offset="52%" stopColor="#C89B3C" />
            <stop offset="100%" stopColor="#7A5A1A" />
          </linearGradient>
        </defs>
        <rect x="1.25" y="1.25" width="29.5" height="29.5" rx="6.5" fill="url(#lol-crest-bg)" stroke="url(#lol-crest-gold)" strokeWidth="1.6" />
        {/* Outer Hextech ring accent */}
        <circle cx="16" cy="16" r="11.2" stroke="#0AC8B9" strokeOpacity="0.45" strokeWidth="1.2" />
        {/* Iconic sculpted golden 'L' rune */}
        <path
          d="M10.5 7.5H16.2L15.2 9.4V20.5H22.2L20.4 24.5H10.5L11.7 22.3V9.6L10.5 7.5Z"
          fill="url(#lol-crest-gold)"
        />
        <path
          d="M15.2 9.4L16.2 7.5H10.5L11.7 9.6V22.3L10.5 24.5H20.4L22.2 20.5H15.2V9.4Z"
          stroke="#FFF3C4"
          strokeOpacity="0.4"
          strokeWidth="0.6"
        />
      </svg>
    );
  }

  if (gameId === 'deadlock') {
    return (
      <svg
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`${className} shrink-0`}
        aria-hidden="true"
      >
        {/* Official Deadlock circular parchment-white reticle-eye emblem */}
        <circle cx="16" cy="16" r="15.2" fill="#EDE0C2" />
        {/* Inner obsidian ring */}
        <circle cx="16" cy="16" r="13.0" stroke="#181512" strokeWidth="1.25" />
        {/* 8 radial spokes (vertical, horizontal & 45-degree diagonals) */}
        <line x1="16" y1="0.8" x2="16" y2="31.2" stroke="#181512" strokeWidth="1.25" />
        <line x1="0.8" y1="16" x2="31.2" y2="16" stroke="#181512" strokeWidth="1.25" />
        <line x1="6.8" y1="6.8" x2="25.2" y2="25.2" stroke="#181512" strokeWidth="1.2" />
        <line x1="25.2" y1="6.8" x2="6.8" y2="25.2" stroke="#181512" strokeWidth="1.2" />
        {/* Curved corner gussets where diagonals meet the inner ring */}
        <circle cx="6.8" cy="6.8" r="1.0" fill="#181512" />
        <circle cx="25.2" cy="6.8" r="1.0" fill="#181512" />
        <circle cx="6.8" cy="25.2" r="1.0" fill="#181512" />
        <circle cx="25.2" cy="25.2" r="1.0" fill="#181512" />
        {/* Centered obsidian almond eye */}
        <path
          d="M6.1 16C9.3 12.1 12.6 10.6 16 10.6C19.4 10.6 22.7 12.1 25.9 16C22.7 19.9 19.4 21.4 16 21.4C12.6 21.4 9.3 19.9 6.1 16Z"
          fill="#181512"
        />
        {/* Warm cream iris ring + solid dark pupil */}
        <circle cx="16" cy="16" r="3.65" fill="#EDE0C2" />
        <circle cx="16" cy="16" r="2.05" fill="#181512" />
      </svg>
    );
  }

  return (
    <span
      className={`${className} rounded-md flex items-center justify-center text-[10px] font-bold shrink-0 border`}
      style={{
        backgroundColor: `${accentColor}1f`,
        borderColor: `${accentColor}55`,
        color: accentColor,
      }}
    >
      {shortName.slice(0, 2).toUpperCase()}
    </span>
  );
}

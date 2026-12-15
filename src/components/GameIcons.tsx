import { memo } from 'react';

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
export const GameIcon = memo(function GameIcon({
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
          <linearGradient id="lol-official-gold" x1="6" y1="2" x2="26" y2="30" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#DFC281" />
            <stop offset="50%" stopColor="#C8AA6E" />
            <stop offset="100%" stopColor="#A68246" />
          </linearGradient>
        </defs>
        {/* Official Riot League of Legends broken golden ring (left crescent + right crescent) */}
        <path
          d="M8.5 6.9A11.8 11.8 0 0 0 8.5 25.1V21.7A8.8 8.8 0 0 1 8.5 10.3V6.9Z"
          fill="url(#lol-official-gold)"
        />
        <path
          d="M17.3 4.3A11.8 11.8 0 0 1 26.8 21.8H23.6A8.8 8.8 0 0 0 17.3 7.3V4.3Z"
          fill="url(#lol-official-gold)"
        />
        {/* Official sculpted Riot League of Legends golden 'L' monogram */}
        <path
          d="M8.8 2.8H15.8V24.1H25.7L24.2 29.2H8.8L10.3 26.6V5.4L8.8 2.8Z"
          fill="url(#lol-official-gold)"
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
});

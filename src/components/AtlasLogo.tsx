import { memo } from 'react';
import { ATLAS_VERSION_LABEL } from '../lib/version';

interface AtlasLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
  showVersion?: boolean;
  className?: string;
}

const ICON_SIZES = {
  sm: 'h-7 w-7',
  md: 'h-9 w-9',
  lg: 'h-12 w-12',
};

export const AtlasLogo = memo(function AtlasLogo({
  size = 'sm',
  showWordmark = true,
  showVersion = true,
  className = '',
}: AtlasLogoProps) {
  return (
    <span className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <svg
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`${ICON_SIZES[size]} shrink-0`}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="atlas-bg-grad" x1="4" y1="4" x2="36" y2="36" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#162238" />
            <stop offset="100%" stopColor="#090F1D" />
          </linearGradient>
          <linearGradient id="atlas-gold-grad" x1="8" y1="6" x2="32" y2="34" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#F5C96B" />
            <stop offset="55%" stopColor="#D69E36" />
            <stop offset="100%" stopColor="#9A6817" />
          </linearGradient>
        </defs>
        {/* Shielded hex frame */}
        <path
          d="M20 2.5L35 11.2V28.8L20 37.5L5 28.8V11.2L20 2.5Z"
          fill="url(#atlas-bg-grad)"
          stroke="url(#atlas-gold-grad)"
          strokeWidth="2"
        />
        {/* Inner tactical compass ring */}
        <circle
          cx="20"
          cy="20"
          r="10.2"
          stroke="#38BDF8"
          strokeOpacity="0.45"
          strokeWidth="1.2"
          strokeDasharray="3 2.5"
        />
        {/* Stylized 'A' apex + compass needle */}
        <path
          d="M20 8.5L28.8 29H24.3L22.4 24.2H17.6L15.7 29H11.2L20 8.5ZM18.9 20.6H21.1L20 17.5L18.9 20.6Z"
          fill="url(#atlas-gold-grad)"
        />
        {/* Telemetry center spark */}
        <circle cx="20" cy="12.2" r="1.5" fill="#38BDF8" />
      </svg>

      {showWordmark && (
        <span className="font-display font-bold tracking-tight text-slate-900 dark:text-white leading-none flex items-baseline gap-1.5">
          <span className={size === 'lg' ? 'text-2xl' : size === 'md' ? 'text-lg' : 'text-base'}>
            Atlas
          </span>
          {showVersion && (
            <span
              className={`font-mono-tabular font-semibold tracking-normal text-slate-500 dark:text-slate-400 ${
                size === 'lg' ? 'text-xs' : 'text-[10px]'
              }`}
              title={`Atlas ${ATLAS_VERSION_LABEL}`}
            >
              {ATLAS_VERSION_LABEL}
            </span>
          )}
        </span>
      )}
    </span>
  );
});

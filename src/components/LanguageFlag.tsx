import { memo } from 'react';
import type { FlagCode } from '../i18n/types';

interface LanguageFlagProps {
  flagCode: FlagCode;
  className?: string;
}

/**
 * Crisp inline SVG flags (never relies on inconsistent OS flag emojis).
 */
export const LanguageFlag = memo(function LanguageFlag({ flagCode, className = 'h-3.5 w-5' }: LanguageFlagProps) {
  if (flagCode === 'br') {
    return (
      <svg
        viewBox="0 0 24 16"
        className={`${className} rounded-[2px] shrink-0 shadow-2xs`}
        aria-hidden="true"
      >
        <rect width="24" height="16" fill="#009B3A" />
        <polygon points="12,1.8 21.8,8 12,14.2 2.2,8" fill="#FFDF00" />
        <circle cx="12" cy="8" r="3.6" fill="#002776" />
        <path d="M8.7 7.5C10.8 6.8 13.4 7.1 15.4 8.6" stroke="#FFFFFF" strokeWidth="0.9" fill="none" />
      </svg>
    );
  }

  if (flagCode === 'us') {
    return (
      <svg
        viewBox="0 0 24 16"
        className={`${className} rounded-[2px] shrink-0 shadow-2xs`}
        aria-hidden="true"
      >
        <rect width="24" height="16" fill="#FFFFFF" />
        <rect y="0" width="24" height="1.8" fill="#B22234" />
        <rect y="3.5" width="24" height="1.8" fill="#B22234" />
        <rect y="7.1" width="24" height="1.8" fill="#B22234" />
        <rect y="10.6" width="24" height="1.8" fill="#B22234" />
        <rect y="14.2" width="24" height="1.8" fill="#B22234" />
        <rect width="10.5" height="8.9" fill="#3C3B6E" />
        <circle cx="2.6" cy="2.2" r="0.65" fill="#FFFFFF" />
        <circle cx="5.2" cy="2.2" r="0.65" fill="#FFFFFF" />
        <circle cx="7.8" cy="2.2" r="0.65" fill="#FFFFFF" />
        <circle cx="3.9" cy="4.4" r="0.65" fill="#FFFFFF" />
        <circle cx="6.5" cy="4.4" r="0.65" fill="#FFFFFF" />
        <circle cx="2.6" cy="6.6" r="0.65" fill="#FFFFFF" />
        <circle cx="5.2" cy="6.6" r="0.65" fill="#FFFFFF" />
        <circle cx="7.8" cy="6.6" r="0.65" fill="#FFFFFF" />
      </svg>
    );
  }

  if (flagCode === 'es') {
    return (
      <svg viewBox="0 0 24 16" className={`${className} rounded-[2px] shrink-0`} aria-hidden="true">
        <rect width="24" height="16" fill="#AA151B" />
        <rect y="4" width="24" height="8" fill="#F1BF00" />
      </svg>
    );
  }

  if (flagCode === 'fr') {
    return (
      <svg viewBox="0 0 24 16" className={`${className} rounded-[2px] shrink-0`} aria-hidden="true">
        <rect width="8" height="16" fill="#0055A4" />
        <rect x="8" width="8" height="16" fill="#FFFFFF" />
        <rect x="16" width="8" height="16" fill="#EF4135" />
      </svg>
    );
  }

  if (flagCode === 'de') {
    return (
      <svg viewBox="0 0 24 16" className={`${className} rounded-[2px] shrink-0`} aria-hidden="true">
        <rect width="24" height="5.3" fill="#000000" />
        <rect y="5.3" width="24" height="5.4" fill="#DD0000" />
        <rect y="10.7" width="24" height="5.3" fill="#FFCE00" />
      </svg>
    );
  }

  if (flagCode === 'jp') {
    return (
      <svg viewBox="0 0 24 16" className={`${className} rounded-[2px] shrink-0`} aria-hidden="true">
        <rect width="24" height="16" fill="#FFFFFF" />
        <circle cx="12" cy="8" r="4.2" fill="#BC002D" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 24 16" className={`${className} rounded-[2px] shrink-0`} aria-hidden="true">
      <rect width="24" height="16" fill="#1E293B" />
      <circle cx="12" cy="8" r="5" fill="none" stroke="#38BDF8" strokeWidth="1.2" />
      <ellipse cx="12" cy="8" rx="2.3" ry="5" fill="none" stroke="#38BDF8" strokeWidth="1" />
      <line x1="7" y1="8" x2="17" y2="8" stroke="#38BDF8" strokeWidth="1" />
    </svg>
  );
});

interface BrandMarkProps {
  className?: string;
}

/**
 * Minimalist architectural private-banking monogram.
 * Inherits `currentColor` (typically `text-accent`) cleanly across Dark, Light, and accent presets.
 */
export function BrandMark({ className = "h-5 w-5 text-accent" }: BrandMarkProps) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      {/* Architectural precision frame */}
      <rect
        x="2.25"
        y="2.25"
        width="27.5"
        height="27.5"
        rx="8"
        stroke="currentColor"
        strokeOpacity="0.32"
        strokeWidth="1.6"
      />
      {/* Balanced vault ledger pillars + ascending top lintel forming a subtle geometric monogram */}
      <rect x="8.5" y="9" width="3.2" height="14" rx="1.6" fill="currentColor" />
      <rect x="8.5" y="9" width="14.5" height="3.1" rx="1.55" fill="currentColor" />
      <rect
        x="14.2"
        y="14.6"
        width="6.8"
        height="2.9"
        rx="1.45"
        fill="currentColor"
        fillOpacity="0.68"
      />
      <rect
        x="19.8"
        y="19.4"
        width="3.2"
        height="3.6"
        rx="1.6"
        fill="currentColor"
        fillOpacity="0.45"
      />
    </svg>
  );
}

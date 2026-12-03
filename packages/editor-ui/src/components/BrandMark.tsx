import { useId } from "react";

/** Paths copied from /logo.svg — used only as the corner badge. */
const LEAF_DARK =
  "M13.39,10.3c1.94,1.36-0.1,3.03,0.2,4.72c-1.23-0.95-2.45-1.91-3.69-2.87c-0.76,0.77-0.39,1.77-0.66,2.61c-4.67-2-6.32-4.63-5.27-8.61c1.28,1.21,2.25,2.68,3.91,3.41c0.28-1.15-0.02-2.33,0.7-3.33c0.94,0.66,1.39,1.82,2.47,2.29C12.18,8.65,13.04,9.13,13.39,10.3z";
const LEAF_LIGHT =
  "M13.39,10.3c-0.78-0.59-1.56-1.18-2.34-1.77c0.03-0.14,0.06-0.29,0.1-0.43c0.22-0.79-0.53-1.99,0.66-2.34c1.2-0.36,2.08,0.52,2.84,1.36c0.05,0.05,0.04,0.15,0.09,0.21C16.42,9.76,16.42,9.76,13.39,10.3z";

export function BrandMark() {
  const id = useId().replace(/:/g, "");
  const face = `brand-face-${id}`;
  const sheen = `brand-sheen-${id}`;
  const clip = `brand-leaf-${id}`;

  return (
    <svg className="brand-mark" viewBox="0 0 64 64" aria-hidden>
      <defs>
        <radialGradient id={face} cx="18%" cy="0%" r="95%">
          <stop offset="0%" stopColor="#3fcead" />
          <stop offset="48%" stopColor="#117864" />
          <stop offset="100%" stopColor="#071f1b" />
        </radialGradient>
        <linearGradient id={sheen} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.16" />
          <stop offset="38%" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
        <clipPath id={clip}>
          <circle cx="46" cy="46" r="11.5" />
        </clipPath>
      </defs>

      <rect x="2" y="2" width="46" height="46" rx="13" fill={`url(#${face})`} />
      <rect x="2" y="2" width="46" height="46" rx="13" fill={`url(#${sheen})`} />
      <rect
        x="2.7"
        y="2.7"
        width="44.6"
        height="44.6"
        rx="12.3"
        fill="none"
        stroke="#ffffff"
        strokeOpacity="0.28"
        strokeWidth="1"
      />
      <path
        d="M13.5 16.5 L20 33 L25 21.5 L30 33 L36.5 16.5"
        fill="none"
        stroke="#f7fffb"
        strokeWidth="4.4"
        strokeLinejoin="round"
        strokeLinecap="round"
      />

      <g className="brand-mark-badge">
        <circle className="brand-mark-halo" cx="46" cy="46" r="15" />
        <circle cx="46" cy="46" r="12.15" fill="#f3f6ef" />
        <circle
          cx="46"
          cy="46"
          r="12.15"
          fill="none"
          stroke="#036F39"
          strokeOpacity="0.28"
          strokeWidth="0.9"
        />
        <g clipPath={`url(#${clip})`}>
          <g transform="translate(34.6 34.4) scale(1.14)">
            <path fill="#036F39" d={LEAF_DARK} />
            <path fill="#A4CC2B" d={LEAF_LIGHT} />
          </g>
        </g>
      </g>
    </svg>
  );
}

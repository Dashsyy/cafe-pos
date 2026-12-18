/** Small line icons that do not depend on the font. Always shown next to a word, never alone. */
const base = {
  width: '1.2em',
  height: '1.2em',
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2.5,
  strokeLinecap: 'square',
  'aria-hidden': true,
} as const;

/** No internet: a signal with a line through it. */
export function OfflineIcon() {
  return (
    <svg {...base}>
      <path d="M2 9a15 15 0 0 1 20 0" />
      <path d="M5.5 12.5a10 10 0 0 1 13 0" />
      <path d="M9 16a5 5 0 0 1 6 0" />
      <path d="M12 20h.01" />
      <path d="M3 3l18 18" />
    </svg>
  );
}

/** Waiting to send: an arrow going up. */
export function WaitingIcon() {
  return (
    <svg {...base}>
      <path d="M12 20V5" />
      <path d="M6 11l6-6 6 6" />
      <path d="M4 22h16" />
    </svg>
  );
}

/** Not paid: a circle with a cross. Always next to the words "Not paid". */
export function NotPaidIcon() {
  return (
    <svg {...base}>
      <circle cx="12" cy="12" r="9" />
      <path d="M8.5 8.5l7 7M15.5 8.5l-7 7" />
    </svg>
  );
}

/** Paid: a tick. */
export function PaidIcon() {
  return (
    <svg {...base}>
      <path d="M4 12.5l5 5L20 6.5" />
    </svg>
  );
}

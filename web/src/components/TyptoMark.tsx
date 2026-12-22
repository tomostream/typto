export function TyptoMark({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 540 540"
      className={className}
      aria-hidden="true"
      focusable="false"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path fill="currentColor" fillRule="evenodd" d="M0 0H540V540H0Z M56 56V484H484V56Z" />
      <rect x="242" y="134" width="56" height="272" fill="currentColor" />
      <rect x="158" y="134" width="56" height="56" fill="currentColor" />
      <rect x="326" y="134" width="56" height="56" fill="currentColor" />
    </svg>
  );
}

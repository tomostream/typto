export function TyptoMark({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 1000 1000"
      className={className}
      aria-hidden="true"
      focusable="false"
      xmlns="http://www.w3.org/2000/svg"
    >
      <rect width="1000" height="1000" fill="#0A0A0A" />
      <path
        fill="#FAFAFA"
        fillRule="evenodd"
        d="M230 230H770V770H230Z M286 286V714H714V286Z"
      />
      <rect x="472" y="364" width="56" height="272" fill="#FAFAFA" />
      <rect x="388" y="364" width="56" height="56" fill="#FAFAFA" />
      <rect x="556" y="364" width="56" height="56" fill="#FAFAFA" />
    </svg>
  );
}

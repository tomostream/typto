export function Footer({ className = "" }: { className?: string }) {
  return (
    <footer className={`border-t border-hairline bg-paper ${className}`}>
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-5 sm:px-6">
        <p className="font-mono text-xs text-muted">© 2026 Typto</p>
      </div>
    </footer>
  );
}

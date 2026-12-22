import { useEffect, useRef, useState } from "react";

const HEADLINE = "Type together and earn together on Base.";

function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Character-by-character hero reveal with a blinking block cursor. Full text is reserved invisibly to avoid layout shift. */
export function TypewriterHeadline({ className = "" }: { className?: string }) {
  const [count, setCount] = useState(() => (prefersReducedMotion() ? HEADLINE.length : 0));
  const [done, setDone] = useState(() => prefersReducedMotion());

  useEffect(() => {
    if (prefersReducedMotion()) return;
    const step = 1100 / HEADLINE.length;
    let i = 0;
    const id = window.setInterval(() => {
      i += 1;
      setCount(i);
      if (i >= HEADLINE.length) {
        window.clearInterval(id);
        setDone(true);
      }
    }, step);
    return () => window.clearInterval(id);
  }, []);

  return (
    <h1 className={`relative ${className}`} aria-label={HEADLINE}>
      <span aria-hidden="true" className="invisible">
        {HEADLINE}
        <span className="typto-caret">|</span>
      </span>
      <span aria-hidden="true" className="absolute inset-0">
        {HEADLINE.slice(0, count)}
        <span className={`typto-caret ${done ? "typto-caret-blink" : ""}`}>|</span>
      </span>
    </h1>
  );
}

/** Adds .is-visible to [data-reveal] descendants when they enter the viewport. */
export function useScrollReveal<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const items = Array.from(root.querySelectorAll<HTMLElement>("[data-reveal]"));
    if (prefersReducedMotion() || !("IntersectionObserver" in window)) {
      items.forEach((el) => el.classList.add("is-visible"));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            io.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.12, rootMargin: "0px 0px -5% 0px" }
    );
    items.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
  return ref;
}

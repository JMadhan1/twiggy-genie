import { useEffect, useRef, useState, type ReactNode } from "react";

/** Tiny, safe markdown: bold and bullet lists, rendered as React nodes (no innerHTML). */
export function RichText({ text }: { text: string }) {
  const inline = (s: string): ReactNode[] =>
    // drop single-asterisk italics, which would otherwise show as symbols
    s.replace(/(?<!\*)\*(?!\*)([^*]+)(?<!\*)\*(?!\*)/g, "$1").split(/(\*\*[^*]+\*\*)/g).map((p, i) =>
      p.startsWith("**") && p.endsWith("**") ? <strong key={i}>{p.slice(2, -2)}</strong> : p,
    );
  return (
    <>
      {text.split("\n").map((line, i) => {
        const bullet = /^\s*(?:[-*•]|\d+\.)\s+(.*)$/.exec(line);
        if (bullet) return <div className="li" key={i}>{inline(bullet[1]!)}</div>;
        if (!line.trim()) return <div className="gap" key={i} />;
        return <div key={i}>{inline(line.replace(/^#+\s*/, ""))}</div>;
      })}
    </>
  );
}

/** Number that rolls to its new value. */
export function CountUp({ value }: { value: number }) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = from.current;
    const t0 = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / 500);
      const v = Math.round(start + (value - start) * (1 - (1 - k) ** 3));
      from.current = v;
      setShown(v);
      if (k < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return <>{shown}</>;
}

export function Confetti() {
  return (
    <div className="confetti" aria-hidden>
      {Array.from({ length: 70 }, (_, i) => (
        <i
          key={i}
          style={{
            left: `${(i * 37) % 100}%`,
            background: `hsl(${(i * 47) % 360} 90% 62%)`,
            animationDelay: `${(i % 14) * 0.06}s`,
            animationDuration: `${1.8 + (i % 5) * 0.3}s`,
          }}
        />
      ))}
    </div>
  );
}

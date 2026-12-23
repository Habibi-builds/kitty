/** Kitty logo mark: five members on a thin ring, one of them taking its turn. */
export function KittyMark({ size = 28 }: { size?: number }) {
  const points = Array.from({ length: 5 }, (_, i) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
    return { x: 16 + 9.5 * Math.cos(a), y: 16 + 9.5 * Math.sin(a), lit: i === 0 };
  });
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <circle cx="16" cy="16" r="9.5" fill="none" stroke="currentColor" strokeWidth="1.1" opacity="0.45" />
      {points.map((p, i) => (
        <circle
          key={i}
          cx={p.x}
          cy={p.y}
          r={p.lit ? 3 : 2.1}
          fill={p.lit ? "var(--color-terracotta)" : "var(--color-card)"}
          stroke={p.lit ? "var(--color-terracotta)" : "currentColor"}
          strokeWidth="1.1"
        />
      ))}
    </svg>
  );
}

// Small line icons for the tool matrices (22×22, drawn with currentColor).
import type { ReactNode } from "react";

const dot = (x: number, y: number, r = 2.2) => <circle cx={x} cy={y} r={r} fill="currentColor" stroke="none" />;

const ICONS: Record<string, ReactNode> = {
  select: <path d="M5 3l12 8-5.5 1.2L15 18l-2.4 1.2-3.4-5.8L5 17z" fill="currentColor" stroke="none" />,
  wall: (
    <>
      <path d="M3 17L19 5" strokeWidth={4} strokeLinecap="round" opacity={0.85} />
    </>
  ),
  door: (
    <>
      <path d="M3 19h4M15 19h4" strokeWidth={3} />
      <path d="M7 19V7" strokeWidth={1.8} />
      <path d="M7 7a12 12 0 0 1 8 12" strokeDasharray="2 2" />
    </>
  ),
  window: (
    <>
      <path d="M2 11h4M16 11h4" strokeWidth={4} />
      <path d="M6 9.5h10M6 12.5h10" />
    </>
  ),
  horizontal: (
    <>
      <path d="M4 11h14" />
      {dot(4, 11)}
      {dot(18, 11)}
      <text x={11} y={7} fontSize={7} textAnchor="middle" fill="currentColor" stroke="none" fontWeight={700}>
        H
      </text>
    </>
  ),
  vertical: (
    <>
      <path d="M11 4v14" />
      {dot(11, 4)}
      {dot(11, 18)}
      <text x={17} y={13.5} fontSize={7} textAnchor="middle" fill="currentColor" stroke="none" fontWeight={700}>
        V
      </text>
    </>
  ),
  parallel: <path d="M4 15L13 4M9 18l9-11" />,
  perpendicular: (
    <>
      <path d="M4 18h14M11 18V4" />
      <path d="M11 14h4v4" strokeWidth={1.2} />
    </>
  ),
  equal: (
    <>
      <path d="M3 7h16M3 15h16" />
      <path d="M10 5l2 4M10 13l2 4" strokeWidth={1.3} />
    </>
  ),
  collinear: (
    <>
      <path d="M2 18L20 4" strokeDasharray="1.5 2.5" strokeWidth={1} />
      <path d="M3.5 16.8l5.5-4.3M13 9.3l5.5-4.3" strokeWidth={2.4} />
    </>
  ),
  pointOnLine: (
    <>
      <path d="M3 17L19 5" />
      {dot(9, 12.5, 3)}
    </>
  ),
  midpoint: (
    <>
      <path d="M3 15h16" />
      <path d="M3 12v6M19 12v6" strokeWidth={1.2} />
      {dot(11, 15, 3)}
    </>
  ),
  symmetric: (
    <>
      <path d="M11 2v18" strokeDasharray="2 2" strokeWidth={1.2} />
      {dot(5, 11, 2.6)}
      {dot(17, 11, 2.6)}
      <path d="M7.5 11h1.5M13 11h1.5" strokeWidth={1.2} />
    </>
  ),
  dimension: (
    <>
      <path d="M4 7v12M18 7v12" strokeWidth={1.2} />
      <path d="M4 12h14" />
      <path d="M7 10l-3 2 3 2M15 10l3 2-3 2" strokeWidth={1.4} />
    </>
  ),
  lock: (
    <>
      <rect x={5} y={10} width={12} height={9} rx={1.5} />
      <path d="M8 10V7a3 3 0 0 1 6 0v3" />
    </>
  ),
  coordX: (
    <>
      <path d="M3 18h16M3 18V4" strokeWidth={1.2} />
      <path d="M3 10h9" strokeDasharray="2 1.5" />
      {dot(13, 10, 2.6)}
      <text x={17} y={9} fontSize={7} textAnchor="middle" fill="currentColor" stroke="none" fontWeight={700}>
        X
      </text>
    </>
  ),
  coordY: (
    <>
      <path d="M3 18h16M3 18V4" strokeWidth={1.2} />
      <path d="M12 18V9" strokeDasharray="2 1.5" />
      {dot(12, 8, 2.6)}
      <text x={18} y={11} fontSize={7} textAnchor="middle" fill="currentColor" stroke="none" fontWeight={700}>
        Y
      </text>
    </>
  ),
  merge: (
    <>
      {dot(4, 5, 2.2)}
      {dot(4, 17, 2.2)}
      <path d="M6 6l7 4.2M6 16l7-4.2" strokeWidth={1.4} />
      {dot(16, 11, 3.2)}
    </>
  ),
  driving: (
    <>
      <path d="M5 11h12" />
      <path d="M8 9l-3 2 3 2M14 9l3 2-3 2" strokeWidth={1.3} />
      <path d="M2.5 5c-1.5 4-1.5 8 0 12M19.5 5c1.5 4 1.5 8 0 12" strokeWidth={1.3} />
    </>
  ),
  construction: <path d="M3 17L19 5" strokeDasharray="3 2.5" strokeWidth={1.8} />,
  delete: (
    <>
      <path d="M4 6h14M9 6V4h4v2" />
      <path d="M6 6l1 13h8l1-13" />
      <path d="M10 9v7M12 9v7" strokeWidth={1.1} />
    </>
  ),
};

export function Icon({ name }: { name: string }) {
  return (
    <svg width={22} height={22} viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {ICONS[name] ?? <circle cx={11} cy={11} r={6} />}
    </svg>
  );
}

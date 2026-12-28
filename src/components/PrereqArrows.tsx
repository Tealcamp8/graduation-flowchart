import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PrereqEdge } from "../lib/types";

interface PrereqArrowsProps {
  edges: PrereqEdge[];
  focusUid: string | null;
  showHistory: boolean;
  /** Changes whenever the cards or columns change, to trigger a re-measure. */
  layoutKey: string;
}

interface EdgeGeometry {
  id: string;
  d: string;
  status: PrereqEdge["status"];
  concurrent: boolean;
  hi: boolean;
  fromCode: string;
  toCode: string;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

function cubicPoint(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const u = 1 - t;
  return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
}

function curvePath(sx: number, sy: number, c1x: number, c1y: number, c2x: number, c2y: number, tx: number, ty: number): string {
  // Stop the line a few pixels before the card so the arrowhead tip lands on the edge.
  let endX = tx;
  let endY = ty;
  for (let i = 0; i < 12; i += 1) {
    const t = 1 - i * 0.004;
    const px = cubicPoint(sx, c1x, c2x, tx, t);
    const py = cubicPoint(sy, c1y, c2y, ty, t);
    if (Math.hypot(px - tx, py - ty) >= 4) {
      endX = px;
      endY = py;
      break;
    }
  }
  return `M ${sx.toFixed(1)} ${sy.toFixed(1)} C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${endX.toFixed(1)} ${endY.toFixed(1)}`;
}

function edgePath(a: Box, b: Box): string {
  const ax = a.x + a.w;
  const ay = a.y + a.h / 2;
  const bx = b.x;
  const by = b.y + b.h / 2;

  if (bx > ax + 12) {
    // Normal forward edge: right side of source -> left side of target.
    const dx = bx - ax;
    const c = Math.max(28, Math.min(170, dx * 0.46));
    return curvePath(ax, ay, ax + c, ay, bx - c, by, bx, by);
  }

  // Same column or backwards edge: loop out on the right side.
  const sx = a.x + a.w;
  const ex = b.x + b.w;
  const bulge = 52;
  const tx = ex;
  const ty = by;
  const vertical = Math.abs(ty - ay) < 4;
  const c1x = sx + bulge;
  const c1y = ay + (vertical ? 2 : 0);
  const c2x = ex + bulge;
  const c2y = ty;
  return curvePath(sx, ay, c1x, c1y, c2x, c2y, tx, ty);
}

export function PrereqArrows({ edges, focusUid, showHistory, layoutKey }: PrereqArrowsProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [geoms, setGeoms] = useState<EdgeGeometry[]>([]);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [tick, setTick] = useState(0);

  // Re-measure when the board content resizes (cards wrap, fonts load, columns change).
  useEffect(() => {
    const svg = svgRef.current;
    const root = svg?.parentElement;
    if (!svg || !root) return;
    const bump = () => setTick((t) => t + 1);
    const observer = new ResizeObserver(bump);
    observer.observe(root);
    window.addEventListener("resize", bump);
    let cancelled = false;
    if (document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (!cancelled) bump();
      });
    }
    return () => {
      cancelled = true;
      observer.disconnect();
      window.removeEventListener("resize", bump);
    };
  }, []);

  useLayoutEffect(() => {
    const svg = svgRef.current;
    const root = svg?.parentElement;
    if (!svg || !root) return;

    const width = root.scrollWidth;
    const height = root.scrollHeight;
    const rootRect = root.getBoundingClientRect();
    const rects = new Map<string, Box>();
    root.querySelectorAll<HTMLElement>("[data-uid]").forEach((el) => {
      const uid = el.dataset.uid;
      if (!uid || rects.has(uid)) return;
      const r = el.getBoundingClientRect();
      rects.set(uid, {
        x: r.left - rootRect.left,
        y: r.top - rootRect.top,
        w: r.width,
        h: r.height,
      });
    });

    const next: EdgeGeometry[] = [];
    for (const edge of edges) {
      if (edge.status === "history" && !showHistory) continue;
      const a = rects.get(edge.fromUid);
      const b = rects.get(edge.toUid);
      if (!a || !b) continue;
      const hi = Boolean(focusUid && (focusUid === edge.fromUid || focusUid === edge.toUid));
      next.push({
        id: edge.id,
        d: edgePath(a, b),
        status: edge.status,
        concurrent: edge.concurrent,
        hi,
        fromCode: edge.fromCode,
        toCode: edge.toCode,
      });
    }
    // Put highlighted edges last so they draw on top.
    next.sort((p, q) => Number(p.hi) - Number(q.hi));
    setSize({ w: width, h: height });
    setGeoms(next);
  }, [edges, focusUid, showHistory, layoutKey, tick]);

  const hasFocus = Boolean(focusUid);

  return (
    <svg
      ref={svgRef}
      className={`edge-layer ${hasFocus ? "has-focus" : ""}`}
      width={size.w}
      height={size.h}
      viewBox={`0 0 ${Math.max(1, size.w)} ${Math.max(1, size.h)}`}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <marker id="gf-arrow-ok" markerUnits="strokeWidth" markerWidth="4.6" markerHeight="3.6" refX="4" refY="1.8" orient="auto">
          <path d="M0,0 L4.6,1.8 L0,3.6 Z" className="mk-ok" />
        </marker>
        <marker id="gf-arrow-history" markerUnits="strokeWidth" markerWidth="4.2" markerHeight="3.4" refX="3.8" refY="1.7" orient="auto">
          <path d="M0,0 L4.2,1.7 L0,3.4 Z" className="mk-history" />
        </marker>
        <marker id="gf-arrow-violation" markerUnits="strokeWidth" markerWidth="4.6" markerHeight="3.6" refX="4" refY="1.8" orient="auto">
          <path d="M0,0 L4.6,1.8 L0,3.6 Z" className="mk-violation" />
        </marker>
      </defs>
      <g>
        {geoms.map((g) => (
          <path
            key={g.id}
            d={g.d}
            className={`edge edge-${g.status} ${g.concurrent ? "edge-concurrent" : ""} ${g.hi ? "edge-hi" : ""} ${hasFocus && !g.hi ? "edge-dim" : ""}`}
            markerEnd={`url(#gf-arrow-${g.status})`}
            data-from={g.fromCode}
            data-to={g.toCode}
          />
        ))}
      </g>
    </svg>
  );
}

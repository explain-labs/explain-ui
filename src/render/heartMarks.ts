import type { HeartOutline, Pt } from "./heartGeometry";

// Where a lesson points in the heart: the diagram's component names, so a step's `diagramHighlight`
// works for both pictures. Names that this heart does not have give null.

export interface Mark {
  ring: Pt[]; // closed outline around the part
  side: "left" | "right"; // margin for the caption
  y: number; // height of the caption
}
export interface Highlight {
  names: string[];
  labels: Record<string, string>; // caption per name; none = ring only
}

const circle = (c: Pt, rx: number, ry = rx): Pt[] =>
  Array.from({ length: 48 }, (_, i) => ({ x: c.x + rx * Math.cos((i * Math.PI) / 24), y: c.y + ry * Math.sin((i * Math.PI) / 24) }));
const mid = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

// each caption has its own height, so no two can overlap
export function markOf(name: string, o: HeartOutline): Mark | null {
  const { aortic, pulmonary } = o.valves;
  switch (name) {
    case "LA": return { ring: o.la, side: "right", y: 440 };
    case "LV": return { ring: o.lv, side: "right", y: 850 };
    case "RA": return { ring: o.ra, side: "left", y: 680 };
    case "RV": return { ring: o.rv, side: "left", y: 920 };
    // also when closed: the lesson closes them while pointing at them
    case "DA": return { ring: circle({ x: 648, y: 285 }, 50, 62), side: "right", y: 290 };
    case "FO": return { ring: circle({ x: 422, y: 527 }, 44), side: "left", y: 510 };
    case "VSD": {
      const c = o.override ? mid(mid(aortic.a, aortic.b), mid(o.override.crestL, o.override.crestR)) : o.vsd?.center;
      return c ? { ring: circle(c, 48), side: "right", y: 660 } : null;
    }
    case "RV_AA": {
      if (!o.override) return null;
      const c = mid(aortic.a, aortic.b);
      return { ring: circle({ x: c.x + aortic.flow.x * 62, y: c.y + aortic.flow.y * 62 }, 58, 48), side: "right", y: 550 };
    }
    case "RV_PA": return { ring: circle(mid(pulmonary.a, pulmonary.b), 50), side: "left", y: 430 };
    default: return null;
  }
}

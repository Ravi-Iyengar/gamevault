import type { MotifKind } from "../themes/seasonThemes";

interface Props {
  motif: MotifKind;
  color: string;
  /** 0-1, kept low — this is background texture, not the focal content. */
  opacity?: number;
}

/**
 * Full-bleed, tileable illustrative line-art background per season.
 * Code-generated (a single SVG <pattern> repeated via a full-size rect)
 * rather than a sourced image asset — see seasonThemes.ts's module doc
 * comment for why. Absolutely positioned by the caller; this component
 * only renders the pattern itself.
 *
 * Each motif is deliberately simple, thin-stroke line art (not filled
 * shapes) so it reads as texture behind month cards rather than
 * competing with them for attention.
 */
export default function SeasonMotifBackground({ motif, color, opacity = 0.16 }: Props) {
  const patternId = `season-motif-${motif}`;

  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full"
      style={{ opacity }}
    >
      <defs>
        <pattern id={patternId} width={120} height={120} patternUnits="userSpaceOnUse">
          {motif === "blossom" && <BlossomTile color={color} />}
          {motif === "sun" && <SunTile color={color} />}
          {motif === "leaves" && <LeavesTile color={color} />}
          {motif === "snow" && <SnowTile color={color} />}
          {motif === "circuit" && <CircuitTile color={color} />}
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${patternId})`} />
    </svg>
  );
}

const STROKE = { fill: "none", strokeWidth: 1.4, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };

/** Five-petal cherry-blossom outline, one large + one small per 120x120
 * tile, at a slight rotation so repeats don't look obviously gridded. */
function BlossomTile({ color }: { color: string }) {
  const petal = "M0,-14 C6,-10 6,10 0,14 C-6,10 -6,-10 0,-14 Z";
  return (
    <g stroke={color} {...STROKE}>
      <g transform="translate(30,32) rotate(12)">
        {[0, 72, 144, 216, 288].map((deg) => (
          <path key={deg} d={petal} transform={`rotate(${deg})`} />
        ))}
        <circle r={2.2} fill={color} stroke="none" />
      </g>
      <g transform="translate(92,84) rotate(-18) scale(0.6)">
        {[0, 72, 144, 216, 288].map((deg) => (
          <path key={deg} d={petal} transform={`rotate(${deg})`} />
        ))}
        <circle r={2.2} fill={color} stroke="none" />
      </g>
    </g>
  );
}

/** Sunburst circle (rays + core) plus a low wavy horizon line, evoking
 * summer light without literal scenery. */
function SunTile({ color }: { color: string }) {
  return (
    <g stroke={color} {...STROKE}>
      <g transform="translate(78,30)">
        <circle r={10} />
        {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
          <line key={deg} x1={0} y1={-15} x2={0} y2={-21} transform={`rotate(${deg})`} />
        ))}
      </g>
      <path d="M-10,100 Q20,88 40,100 T90,100 T140,100" />
    </g>
  );
}

/** Two overlapping maple-leaf outlines at different scales/rotations per
 * tile, with a short stem each. */
function LeavesTile({ color }: { color: string }) {
  const leaf =
    "M0,-16 C4,-10 12,-8 12,-1 C12,3 8,4 8,4 C11,7 12,12 9,15 C6,13 3,13 1,15 C1,18 0,21 0,22 C0,21 -1,18 -1,15 C-3,13 -6,13 -9,15 C-12,12 -11,7 -8,4 C-8,4 -12,3 -12,-1 C-12,-8 -4,-10 0,-16 Z";
  return (
    <g stroke={color} {...STROKE}>
      <path d={leaf} transform="translate(28,40) rotate(-20) scale(1.1)" />
      <path d={leaf} transform="translate(88,86) rotate(35) scale(0.75)" />
    </g>
  );
}

/** Futuristic theme's motif — a small right-angle circuit-board trace
 * with a couple of node dots, matching the existing amber/red
 * "futuristic" visual language without needing any new colors. */
function CircuitTile({ color }: { color: string }) {
  return (
    <g stroke={color} {...STROKE}>
      <path d="M10,20 H45 V55 H90" />
      <path d="M20,90 V70 H60 V40 H110" />
      <circle cx={45} cy={20} r={2.4} fill={color} stroke="none" />
      <circle cx={90} cy={55} r={2.4} fill={color} stroke="none" />
      <circle cx={20} cy={90} r={2.4} fill={color} stroke="none" />
      <circle cx={60} cy={40} r={2.4} fill={color} stroke="none" />
    </g>
  );
}

/** Two classic six-pointed snowflake outlines (simple line spokes with
 * short cross-ticks) at different scales per tile. */
function SnowTile({ color }: { color: string }) {
  function Flake({ r }: { r: number }) {
    return (
      <g>
        {[0, 60, 120].map((deg) => (
          <g key={deg} transform={`rotate(${deg})`}>
            <line x1={0} y1={-r} x2={0} y2={r} />
            <line x1={0} y1={-r * 0.55} x2={r * 0.22} y2={-r * 0.75} />
            <line x1={0} y1={-r * 0.55} x2={-r * 0.22} y2={-r * 0.75} />
            <line x1={0} y1={r * 0.55} x2={r * 0.22} y2={r * 0.75} />
            <line x1={0} y1={r * 0.55} x2={-r * 0.22} y2={r * 0.75} />
          </g>
        ))}
      </g>
    );
  }
  return (
    <g stroke={color} {...STROKE}>
      <g transform="translate(30,34)">
        <Flake r={13} />
      </g>
      <g transform="translate(90,88) rotate(20)">
        <Flake r={8} />
      </g>
    </g>
  );
}

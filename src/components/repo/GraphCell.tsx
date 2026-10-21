import { memo } from 'react';
import { initials } from '../../lib/format';
import type { GraphRow } from '../../lib/graph';

/** Largeur d'une voie du graphe, en px. */
export const LANE_WIDTH = 18;
const PAD = 8;

export const laneX = (lane: number) => PAD + lane * LANE_WIDTH + LANE_WIDTH / 2;
export const graphWidth = (lanes: number) => PAD * 2 + Math.max(1, lanes) * LANE_WIDTH;
const lane = (color: number) => `var(--lane-${color})`;

export type NodeKind = 'commit' | 'merge' | 'stash' | 'wip';

/**
 * Cellule du graphe pour une ligne : traits qui la traversent, arrivent sur le commit ou en
 * partent, puis le nœud (initiales de l'auteur, comme les avatars de GitKraken).
 */
export const GraphCell = memo(function GraphCell({
  row,
  width,
  height,
  kind,
  author,
  avatar,
  head,
  onAvatarError,
}: {
  row: GraphRow;
  width: number;
  height: number;
  kind: NodeKind;
  author: string;
  /** Photo de l'auteur (sinon ses initiales sur la couleur de la branche). */
  avatar?: string | null;
  /** Commit pointé par HEAD : anneau autour du nœud. */
  head: boolean;
  onAvatarError?: (url: string) => void;
}) {
  const mid = height / 2;
  const cx = laneX(row.col);
  const r = Math.min(10, height / 2 - 4);
  const dashed = kind === 'wip';

  return (
    <svg className="graph-cell" width={width} height={height} aria-hidden>
      {row.lines.map((l, i) => {
        const x1 = laneX(l.from);
        const x2 = laneX(l.to);
        let d: string;
        if (l.kind === 'pass') d = `M${x1} 0V${height}`;
        else if (l.kind === 'in')
          d =
            x1 === x2
              ? `M${x1} 0V${mid}`
              : `M${x1} 0C${x1} ${mid * 0.9} ${x1} ${mid} ${x2 + Math.sign(x1 - x2) * r} ${mid}`;
        else
          d =
            x1 === x2
              ? `M${x1} ${mid}V${height}`
              : `M${x1 + Math.sign(x2 - x1) * r} ${mid}C${x2} ${mid} ${x2} ${mid * 1.1} ${x2} ${height}`;
        return (
          <path
            key={i}
            d={d}
            stroke={lane(l.color)}
            strokeWidth={2}
            fill="none"
            strokeDasharray={dashed && l.kind === 'out' ? '3 3' : undefined}
          />
        );
      })}
      {kind === 'wip' ? (
        <circle
          cx={cx}
          cy={mid}
          r={r - 1}
          fill="var(--bg)"
          stroke={lane(row.color)}
          strokeWidth={2}
          strokeDasharray="3 2.5"
        />
      ) : kind === 'merge' ? (
        <circle
          cx={cx}
          cy={mid}
          r={Math.max(4, r * 0.45)}
          fill={lane(row.color)}
          stroke="var(--bg)"
          strokeWidth={2}
        />
      ) : kind === 'stash' ? (
        <rect
          x={cx - r + 2}
          y={mid - r + 2}
          width={(r - 2) * 2}
          height={(r - 2) * 2}
          rx={3}
          fill="var(--bg)"
          stroke={lane(row.color)}
          strokeWidth={2}
          strokeDasharray="2.5 2"
        />
      ) : (
        <g>
          {head && (
            <circle cx={cx} cy={mid} r={r + 3} fill="none" stroke="var(--text)" strokeWidth={1.5} />
          )}
          <circle cx={cx} cy={mid} r={r} fill={lane(row.color)} />
          {avatar ? (
            // Photo découpée en disque, cerclée de la couleur de la branche (à la GitKraken).
            <>
              <image
                href={avatar}
                x={cx - r + 1.5}
                y={mid - r + 1.5}
                width={(r - 1.5) * 2}
                height={(r - 1.5) * 2}
                preserveAspectRatio="xMidYMid slice"
                style={{ clipPath: 'circle(50%)' }}
                onError={() => onAvatarError?.(avatar)}
              />
            </>
          ) : (
            r >= 8 && (
              <text x={cx} y={mid} dy="0.35em" textAnchor="middle" className="graph-initials">
                {initials(author)}
              </text>
            )
          )}
        </g>
      )}
    </svg>
  );
});

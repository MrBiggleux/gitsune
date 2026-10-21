/**
 * Disposition du graphe des commits, à la GitKraken : chaque commit reçoit une colonne
 * (« voie ») et une couleur ; chaque ligne du tableau sait quels traits dessiner.
 *
 * Les commits arrivent dans l'ordre topologique (enfants avant parents). On garde la liste
 * des voies ouvertes : chacune attend un commit précis (le parent du dernier commit posé
 * dessus). Un commit prend la voie qui l'attend ; ses autres voies en attente se referment
 * sur lui (branches fusionnées) ; son premier parent continue sa voie, les autres parents
 * (fusions) ouvrent de nouvelles voies. Les voies ne glissent jamais : les traits restent
 * droits, et une voie libérée est réutilisée par la branche suivante.
 */

/** Nombre de couleurs de branches (variables CSS `--lane-0` à `--lane-9`). */
export const LANE_COLORS = 10;

export interface GraphLine {
  /** `pass` : traverse la ligne ; `in` : arrive d'en haut sur le commit ; `out` : en part vers le bas. */
  kind: 'pass' | 'in' | 'out';
  /** Voie en haut de la ligne (`pass`, `in`) ou au niveau du commit (`out`). */
  from: number;
  /** Voie en bas (`pass`, `out`) ou au niveau du commit (`in`). */
  to: number;
  color: number;
}

export interface GraphRow {
  /** Voie du commit. */
  col: number;
  color: number;
  /** Le commit a au moins un enfant chargé (un trait arrive par le haut). */
  hasChild: boolean;
  merge: boolean;
  lines: GraphLine[];
  /** Nombre de voies occupées sur cette ligne (largeur utile). */
  width: number;
}

export interface GraphInput {
  id: string;
  parents: string[];
}

export interface Graph {
  rows: GraphRow[];
  /** Largeur maximale, en voies. */
  width: number;
}

export function layoutGraph(commits: GraphInput[]): Graph {
  // Voie → commit attendu (null : libre) et sa couleur.
  const lanes: (string | null)[] = [];
  const colors: number[] = [];
  let nextColor = 0;
  let maxWidth = 0;
  const rows: GraphRow[] = [];

  const allocate = (id: string, color?: number) => {
    let index = lanes.indexOf(null);
    if (index < 0) index = lanes.push(null) - 1;
    lanes[index] = id;
    colors[index] = color ?? nextColor++ % LANE_COLORS;
    return index;
  };

  for (const commit of commits) {
    // Voies qui attendent ce commit : la première devient la sienne, les autres s'y referment.
    const waiting: number[] = [];
    lanes.forEach((id, i) => {
      if (id === commit.id) waiting.push(i);
    });
    const hasChild = waiting.length > 0;
    const col = hasChild ? waiting[0] : allocate(commit.id);
    const color = colors[col];
    const before = lanes.slice();

    const lines: GraphLine[] = [];
    for (const i of waiting) lines.push({ kind: 'in', from: i, to: col, color: colors[i] });
    for (const i of waiting) lanes[i] = null;

    // Parents : le premier continue toujours la voie (si une autre voie l'attend déjà, les
    // deux se rejoindront sur lui, à gauche) ; les suivants rejoignent la voie qui les attend
    // ou en ouvrent une.
    commit.parents.forEach((parent, n) => {
      if (n === 0) {
        lanes[col] = parent;
        lines.push({ kind: 'out', from: col, to: col, color });
        return;
      }
      const existing = lanes.indexOf(parent);
      const lane = existing >= 0 ? existing : allocate(parent);
      lines.push({ kind: 'out', from: col, to: lane, color: colors[lane] });
    });

    // Voies qui traversent la ligne sans toucher au commit.
    before.forEach((id, i) => {
      if (id !== null && id !== commit.id && lanes[i] === id) {
        lines.push({ kind: 'pass', from: i, to: i, color: colors[i] });
      }
    });

    while (lanes.length && lanes[lanes.length - 1] === null) lanes.pop();
    const width = Math.max(col + 1, before.length, lanes.length);
    maxWidth = Math.max(maxWidth, width);
    rows.push({ col, color, hasChild, merge: commit.parents.length > 1, lines, width });
  }

  return { rows, width: maxWidth };
}

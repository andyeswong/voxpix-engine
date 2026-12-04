// ESTRUCTURAS: un modelo grande (una casa, un puente, una torre) partido en piezas de bloque de N x N x N, para ponerlo
// en un mundo de bloques como bloques de la rejilla (y no como entidad ni como vóxeles sueltos).
//   - addStructure trocea el modelo en celdas de N desde la esquina mínima de su caja: cada celda con algo es un tipo
//     del BlockSet (`nombre@i,j,k`); las vacías son aire y no se añaden. Las rampas del modelo tienen que estar en la
//     paleta del set (mismo nombre y colores): la paleta del mundo la manda el set.
//   - Para colocarla, dos caminos:
//       placeStructure: directo en la rejilla, con el giro por celda de BlockGrid (no crea tipos de más); vacía las
//         celdas de aire de la huella, así una casa sobre una ladera queda hueca.
//       structureCells: la lista [dx, dy, dz, id] para sembrarla como un árbol (la regla scatter de un mapa). Una
//         región generada no guarda giro por celda: cada giro pedido en addStructure (opción yaws) se añade como
//         variante ya girada (`nombre@i,j,k@90`).
//   - El ancla es la esquina mínima de la huella: la celda (0, 0, 0) de la estructura, también girada.
// docs/motor.md, "Estructuras".
import { Model, decode, material, clipsFromFile, rampOf, rgbOf, type ModelFile, type ModelFileV2, type ModelFileV3, type Palette } from '../core';
import type { SourceKind } from '../lighting/lights';
import { rampMap, turnCell, type Yaw } from './edit';
import type { BlockGrid, BlockProps, BlockSet } from './blocks';
import type { Box3 } from './changes';

export interface StructurePiece { cell: [number, number, number]; id: string; type: number }

// Una estructura con un giro: su tamaño en celdas, sus piezas y la celda de su puerta (o null)
export interface StructureLayout {
  cells: [number, number, number];
  pieces: StructurePiece[];
  // La puerta: la celda de abajo (k = 0) de la cara de delante (la de y mínima del modelo sin girar) que está vacía y
  // tiene piezas a sus dos lados en esa cara; girada con la estructura. null si no hay
  door: [number, number, number] | null;
}

export interface Structure {
  name: string;
  size: number;                                   // N: el lado de una celda, el del set
  layouts: Partial<Record<Yaw, StructureLayout>>; // los giros añadidos al set (siempre el 0)
}

export interface AddStructureOptions {
  yaws?: Yaw[];                       // los giros que se añaden como variantes (para structureCells); por defecto [0]
  props?: Partial<BlockProps>;        // lo que se diga de todas las piezas (density...); solid, light y emissive salen de sus rampas
  // La luz de las piezas que brillan: cada pieza con vóxeles de rampa emisiva (una ventana encendida, un fuego, una
  // farola) emite una luz de bloque (BlockProps.emits) desde el centro de esos vóxeles y con su color medio, como una
  // antorcha puesta. kind, radius e intensity la ajustan (por defecto 'lamp' y los suyos); color, el de la luz en vez del
  // color medio de esos vóxeles ('#rrggbb', con el canal más alto a 1 como el medio, o [r, g, b] tal cual: unas runas
  // lavanda con brillo azul verdoso tiñen de lo que no son); false, ninguna. Un emits en props manda sobre esto
  light?: false | PieceLightOptions;
}

export interface PieceLightOptions {
  kind?: SourceKind; radius?: number; intensity?: number; color?: string | readonly [number, number, number];
  // 'structure': UNA luz por estructura (por giro), desde el centro de todos sus vóxeles emisivos, en vez de una por pieza
  // que los tiene (lo de por defecto, 'piece'). Las luces fijas se suman sin tope: unas ventanas partidas en varias celdas
  // y un hogar juntos quemaban el interior a blanco. Va en la pieza cuya celda tiene ese centro o, si la celda está vacía
  // (el hueco de una casa), en la más cercana a él, con su punto fuera de su celda
  per?: 'piece' | 'structure';
}

// La luz que emite una pieza: el centro de sus vóxeles de rampa emisiva (en vóxeles del bloque, con el medio de la celda)
// y su color medio, con el canal más alto a 1 (el tono; la fuerza la da intensity), o el de o.color. null si no tiene
// ninguno
export function pieceLight(voxels: ReadonlyArray<readonly [number, number, number, number]>, palette: Palette, o: PieceLightOptions = {}): NonNullable<BlockProps['emits']> | null {
  let n = 0, sx = 0, sy = 0, sz = 0, r = 0, g = 0, b = 0;
  for (const [x, y, z, v] of voxels) {
    const { ramp, tone } = decode(v), rp = rampOf(palette, ramp);
    if (!rp.emissive) continue;
    const [cr, cg, cb] = rgbOf(rp.colors[Math.min(tone, rp.colors.length - 1)]!);
    n++; sx += x + 0.5; sy += y + 0.5; sz += z + 0.5; r += cr; g += cg; b += cb;
  }
  if (!n) return null;
  if (typeof o.color === 'string') [r, g, b] = rgbOf(o.color);
  const m = typeof o.color === 'object' ? 1 : Math.max(r, g, b) || 1;
  if (typeof o.color === 'object') [r, g, b] = o.color;
  return {
    kind: o.kind ?? 'lamp',
    at: [sx / n, sy / n, sz / n],
    color: [r / m, g / m, b / m],
    ...(o.radius !== undefined ? { radius: o.radius } : {}),
    ...(o.intensity !== undefined ? { intensity: o.intensity } : {}),
  };
}

type Vox = [number, number, number, number];

// Los vóxeles de un modelo, o del cuadro 0 del primer clip de un fichero
function voxelsOf(model: Model | ModelFile | ModelFileV2 | ModelFileV3): { voxels: Vox[]; palette: Model['palette'] } {
  const m = model instanceof Model ? model : clipsFromFile(model)[0]!.frames[0]!.model;
  return { voxels: [...m.entries()] as Vox[], palette: m.palette };
}

// Gira los vóxeles en su caja [0, w) x [0, d) como BlockGrid gira una celda (turnCell), y los deja en su caja girada
function turnVoxels(vs: Vox[], w: number, d: number, yaw: Yaw): Vox[] {
  return vs.map(([x, y, z, v]) => {
    let [tx, ty] = turnCell(x, y, yaw);
    tx += yaw === 90 || yaw === 180 ? w : 0;
    ty += yaw === 180 || yaw === 270 ? d : 0;
    if (yaw === 90) tx = tx - w + d;                  // la caja girada mide d x w
    if (yaw === 270) ty = ty - d + w;
    return [tx, ty, z, v];
  });
}

// La celda (i, j) de una huella de cx x cy, girada como turnCell, en la huella girada
export function turnCellIndex(i: number, j: number, cx: number, cy: number, yaw: Yaw): [number, number] {
  switch (yaw) {
    case 90: return [cy - 1 - j, i];
    case 180: return [cx - 1 - i, cy - 1 - j];
    case 270: return [j, cx - 1 - i];
    default: return [i, j];
  }
}

export function addStructure(set: BlockSet, name: string, model: Model | ModelFile | ModelFileV2 | ModelFileV3, opts: AddStructureOptions = {}): Structure {
  const N = set.size;
  const { voxels, palette } = voxelsOf(model);
  if (!voxels.length) throw new Error(`la estructura "${name}" está vacía`);
  let map: Int16Array;
  try { map = rampMap(palette, set.palette); } catch (e) { throw new Error(`la estructura "${name}": ${(e as Error).message.replace('paleta del mundo', 'paleta del set')}`); }
  // A la esquina mínima, con los valores en la paleta del set
  const lo = [0, 1, 2].map((i) => Math.min(...voxels.map((p) => p[i]!)));
  const hi = [0, 1, 2].map((i) => Math.max(...voxels.map((p) => p[i]!)));
  const W = hi[0]! - lo[0]! + 1;
  const base: Vox[] = voxels.map(([x, y, z, v]) => {
    const { ramp, tone } = decode(v);
    return [x - lo[0]!, y - lo[1]!, z - lo[2]!, material(map[ramp]!, tone)];
  });
  const cells0: [number, number, number] = [Math.ceil(W / N), Math.ceil((hi[1]! - lo[1]! + 1) / N), Math.ceil((hi[2]! - lo[2]! + 1) / N)];
  // La puerta, sin girar: en la fila de delante (j = 0) y abajo (k = 0)
  const filled0 = new Set(base.map(([x, y, z]) => `${Math.floor(x / N)},${Math.floor(y / N)},${Math.floor(z / N)}`));
  let door0: [number, number] | null = null;
  for (let i = 1; i < cells0[0] - 1 && !door0; i++) {
    if (!filled0.has(`${i},0,0`) && filled0.has(`${i - 1},0,0`) && filled0.has(`${i + 1},0,0`)) door0 = [i, 0];
  }
  const st: Structure = { name, size: N, layouts: {} };
  const yaws = [...new Set<Yaw>([0, ...(opts.yaws ?? [])])];
  for (const yaw of yaws) {
    // Se gira en la caja de celdas enteras (no en la del modelo), como gira la rejilla cada celda: así una variante
    // girada es lo mismo que las piezas sin girar puestas con ese giro, aunque el modelo no mida un múltiplo de N
    const vs = yaw ? turnVoxels(base, cells0[0] * N, cells0[1] * N, yaw) : base;
    const cells: [number, number, number] = yaw === 90 || yaw === 270 ? [cells0[1], cells0[0], cells0[2]] : [...cells0];
    const byCell = new Map<string, Vox[]>();
    for (const [x, y, z, v] of vs) {
      const k = `${Math.floor(x / N)},${Math.floor(y / N)},${Math.floor(z / N)}`;
      let l = byCell.get(k);
      if (!l) byCell.set(k, (l = []));
      l.push([x % N, y % N, z % N, v]);
    }
    const pieces: StructurePiece[] = [];
    const keys = [...byCell.keys()].sort((a, b) => {
      const pa = a.split(',').map(Number), pb = b.split(',').map(Number);
      return pa[2]! - pb[2]! || pa[1]! - pb[1]! || pa[0]! - pb[0]!;
    });
    // (una luz por estructura: la de todos sus vóxeles, y la celda que la lleva)
    let whole: { light: NonNullable<BlockProps['emits']>; host: string } | null = null;
    if (opts.light && opts.light.per === 'structure' && !opts.props?.emits) {
      const l = pieceLight(vs, set.palette, opts.light);
      if (l) {
        const [ax, ay, az] = l.at!, own = `${Math.floor(ax / N)},${Math.floor(ay / N)},${Math.floor(az / N)}`;
        let host = own, best = Infinity;
        if (!byCell.has(own)) for (const k of keys) {
          const [i, j, kz] = k.split(',').map(Number) as [number, number, number];
          const d = Math.hypot((i + 0.5) * N - ax, (j + 0.5) * N - ay, (kz + 0.5) * N - az);
          if (d < best) { best = d; host = k; }
        }
        whole = { light: l, host };
      }
    }
    for (const k of keys) {
      const cell = k.split(',').map(Number) as [number, number, number];
      const id = `${name}@${cell.join(',')}${yaw ? `@${yaw}` : ''}`;
      const vs = byCell.get(k)!;
      const emits = opts.props?.emits ?? (opts.light === false ? null
        : whole ? (k === whole.host ? { ...whole.light, at: [whole.light.at![0] - cell[0] * N, whole.light.at![1] - cell[1] * N, whole.light.at![2] - cell[2] * N] as const } : null)
        : opts.light?.per === 'structure' ? null : pieceLight(vs, set.palette, opts.light || {}));
      const type = set.add(id, vs, { ...(opts.props ?? {}), ...(emits ? { emits } : {}) });
      pieces.push({ cell, id, type });
    }
    let door: [number, number, number] | null = null;
    if (door0) {
      // En las celdas de la huella sin girar: la caja de cx0 x cy0 se gira como sus vóxeles
      const [i, j] = turnCellIndex(door0[0], door0[1], cells0[0], cells0[1], yaw);
      door = [i, j, 0];
    }
    st.layouts[yaw] = { cells, pieces, door };
  }
  return st;
}

function layout(s: Structure, yaw: Yaw): StructureLayout {
  const l = s.layouts[yaw];
  if (!l) throw new Error(`la estructura "${s.name}" no tiene el giro ${yaw}: se pide en addStructure (opción yaws); tiene ${Object.keys(s.layouts).join(', ')}`);
  return l;
}

// La lista para sembrarla (scatter.structure): [dx, dy, dz, id] en celdas, desde su esquina mínima, con el giro ya
// hecho en las piezas (la variante de ese giro). Con air, las celdas vacías de su caja van con ese id (para vaciarlas)
export function structureCells(s: Structure, yaw: Yaw = 0, opts: { air?: string } = {}): Array<[number, number, number, string]> {
  const l = layout(s, yaw);
  const out: Array<[number, number, number, string]> = l.pieces.map((p) => [p.cell[0], p.cell[1], p.cell[2], p.id]);
  if (opts.air !== undefined) {
    const has = new Set(l.pieces.map((p) => p.cell.join(',')));
    for (let k = 0; k < l.cells[2]; k++) for (let j = 0; j < l.cells[1]; j++) for (let i = 0; i < l.cells[0]; i++) {
      if (!has.has(`${i},${j},${k}`)) out.push([i, j, k, opts.air]);
    }
  }
  return out;
}

// La pone en la rejilla con su esquina mínima (girada) en at: las piezas sin girar, cada una en su celda girada y con el
// giro de la rejilla. Con clear (por defecto), las celdas vacías de su caja quedan vacías. Da la caja de lo que cambió
export function placeStructure(grid: BlockGrid, s: Structure, at: readonly [number, number, number], yaw: Yaw = 0, opts: { clear?: boolean } = {}): Box3 | null {
  const l = layout(s, 0);
  const [cx, cy, cz] = l.cells;
  let box: Box3 | null = null;
  const grow = (b: Box3 | null) => {
    if (!b) return;
    if (!box) { box = { ...b }; return; }
    box.x0 = Math.min(box.x0, b.x0); box.y0 = Math.min(box.y0, b.y0); box.z0 = Math.min(box.z0, b.z0);
    box.x1 = Math.max(box.x1, b.x1); box.y1 = Math.max(box.y1, b.y1); box.z1 = Math.max(box.z1, b.z1);
  };
  const has = new Set<string>();
  for (const p of l.pieces) {
    const [i, j] = turnCellIndex(p.cell[0], p.cell[1], cx, cy, yaw);
    has.add(`${i},${j},${p.cell[2]}`);
    grow(grid.set(at[0] + i, at[1] + j, at[2] + p.cell[2], p.type, yaw));
  }
  if (opts.clear ?? true) {
    const [tx, ty] = yaw === 90 || yaw === 270 ? [cy, cx] : [cx, cy];
    for (let k = 0; k < cz; k++) for (let j = 0; j < ty; j++) for (let i = 0; i < tx; i++) {
      if (!has.has(`${i},${j},${k}`)) grow(grid.set(at[0] + i, at[1] + j, at[2] + k, 0));
    }
  }
  return box;
}

// Estructuras: un modelo grande partido en piezas de bloque (addStructure), puesto en la rejilla con su giro por celda
// (placeStructure) o sembrado como lista de celdas con variantes ya giradas (structureCells). Trocear y juntar da el
// modelo; las celdas vacías son aire; girar las piezas en la rejilla es lo mismo que girar el modelo entero y
// trocearlo, y lo mismo que poner la variante girada; la huella girada empieza en el ancla; clear vacía lo que había
import { describe, it, expect } from 'vitest';
import { Model, material, type Palette } from '../src/core';
import { StaticVoxels, WorldState } from '../src/world/state';
import { BlockSet, BlockGrid } from '../src/world/blocks';
import { addStructure, placeStructure, structureCells } from '../src/world/structure';
import type { Yaw } from '../src/world/edit';

const N = 4;
const PAL: Palette = { ramps: [
  { name: 'piedra', colors: ['#202428', '#3a4048', '#565e68', '#76808c'] },
  { name: 'tierra', colors: ['#2a1a10', '#4a3020', '#6a4a30'] },
  { name: 'tabla', colors: ['#4a3018', '#6a4626', '#8c6036'] },
] };
type Vox = [number, number, number, number];

// Una "casa" de 3 x 3 x 2 celdas (12 x 12 x 8, el modelo desde x = -6): muros de piedra en las celdas del borde, una
// marca de tabla en la esquina (-6, -6) para ver el giro, la celda de la puerta (la del medio de delante, abajo)
// vacía y el interior vacío; un tejado plano de tabla arriba (k = 1) entero
function house(): Model {
  const m = new Model(PAL, 'casa');
  for (let z = 0; z < 8; z++) for (let y = -6; y < 6; y++) for (let x = -6; x < 6; x++) {
    const ci = Math.floor((x + 6) / N), cj = Math.floor((y + 6) / N), ck = Math.floor(z / N);
    if (ck === 1) { if (z === 7) m.set(x, y, z, material(2, 1)); continue; }
    if (ci === 1 && cj === 1) continue;                        // el interior
    if (ci === 1 && cj === 0) continue;                        // la puerta
    const edge = x === -6 || x === 5 || y === -6 || y === 5 || (x === -3 || x === 2) && cj === 0;
    if (!edge) continue;
    m.set(x, y, z, material(x === -6 && y === -6 ? 2 : 0, 1));
  }
  return m;
}
// Un modelo que no mide un múltiplo de N (10 x 6 x 3) y no es simétrico
function odd(): Model {
  const m = new Model(PAL, 'raro');
  for (let z = 0; z < 3; z++) for (let y = 0; y < 6; y++) for (let x = 0; x < 10; x++) if ((x + 2 * y + z) % 3 !== 0) m.set(x, y, z, material(x < 3 ? 2 : 0, 1));
  return m;
}
const set = () => new BlockSet('prueba', N, PAL);
function world(): { st: WorldState; grid: BlockGrid; set: BlockSet } {
  const s = new StaticVoxels(PAL, 32, 32, 0, 23);
  const st = new WorldState(s, [], null);
  const bs = set();
  bs.add('tierra', (function* () { for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) yield [x, y, z, material(1, 1)] as const; })());
  return { st, grid: new BlockGrid(st, bs), set: bs };
}
// Los vóxeles de una caja del mundo, relativos a su esquina
function read(st: WorldState, x0: number, y0: number, z0: number, w: number, d: number, h: number): Vox[] {
  const out: Vox[] = [];
  for (let z = 0; z < h; z++) for (let y = 0; y < d; y++) for (let x = 0; x < w; x++) {
    const v = st.solid.get(x0 + x, y0 + y, z0 + z);
    if (v) out.push([x, y, z, v]);
  }
  return out;
}
const sortV = (vs: Vox[]) => vs.map((p) => p.join(',')).sort();
// El modelo entero girado (en su caja de celdas enteras, a la esquina), en la paleta del set
function turned(m: Model, yaw: Yaw): Vox[] {
  const vs = [...m.entries()] as Vox[];
  const lo = [0, 1].map((i) => Math.min(...vs.map((p) => p[i]!)));
  const zlo = Math.min(...vs.map((p) => p[2]));
  const W = Math.ceil((Math.max(...vs.map((p) => p[0])) - lo[0]! + 1) / N) * N, D = Math.ceil((Math.max(...vs.map((p) => p[1])) - lo[1]! + 1) / N) * N;
  return vs.map(([x, y, z, v]) => {
    const a = x - lo[0]!, b = y - lo[1]!;
    const [tx, ty] = yaw === 90 ? [D - 1 - b, a] : yaw === 180 ? [W - 1 - a, D - 1 - b] : yaw === 270 ? [b, W - 1 - a] : [a, b];
    return [tx, ty, z - zlo, v];
  });
}

describe('estructuras', () => {
  it('trocear y volver a juntar da el modelo; las celdas vacías son aire; la puerta es la celda vacía de delante', () => {
    const bs = set(), m = house();
    const s = addStructure(bs, 'casa', m);
    const l = s.layouts[0]!;
    expect(l.cells).toEqual([3, 3, 2]);
    // 9 celdas abajo menos el interior y la puerta, y las 9 del tejado
    expect(l.pieces.length).toBe(7 + 9);
    expect(l.pieces.some((p) => p.cell.join() === '1,1,0' || p.cell.join() === '1,0,0')).toBe(false);
    expect(l.door).toEqual([1, 0, 0]);
    const back: Vox[] = [];
    for (const p of l.pieces) for (const [x, y, z, v] of bs.get(p.type).model.entries()) back.push([p.cell[0] * N + x, p.cell[1] * N + y, p.cell[2] * N + z, v]);
    expect(sortV(back)).toEqual(sortV(turned(m, 0)));
    expect(bs.ids()).toContain('casa@0,0,0');
  });

  it('una rampa que no está en la paleta del set es un error que la nombra', () => {
    const m = new Model({ ramps: [...PAL.ramps, { name: 'oro', colors: ['#7a5a10', '#b88a18'] }] }, 'x');
    m.set(0, 0, 0, material(3, 1));
    expect(() => addStructure(set(), 'x', m)).toThrow(/"x".*oro/);
  });

  for (const yaw of [0, 90, 180, 270] as Yaw[]) it(`giro ${yaw}: en la rejilla, igual al modelo girado y a su variante; la huella empieza en el ancla`, () => {
    for (const make of [house, odd]) {
      const m = make();
      const a = world();
      const s = addStructure(a.set, m.name, m, { yaws: [yaw] });
      const l = s.layouts[yaw]!;
      const at: [number, number, number] = [2, 1, 1];
      placeStructure(a.grid, s, at, yaw);
      const [cx, cy, cz] = l.cells;
      const got = read(a.st, at[0] * N, at[1] * N, at[2] * N, cx * N, cy * N, cz * N);
      expect(sortV(got), `${m.name} ${yaw}`).toEqual(sortV(turned(m, yaw)));
      // Nada fuera de la huella girada
      expect(read(a.st, 0, 0, 0, 32, 32, 24).length).toBe(got.length);
      // La variante girada, sembrada con giro 0 por structureCells, da lo mismo
      const b = world();
      const sb = addStructure(b.set, m.name, m, { yaws: [yaw] });
      for (const [dx, dy, dz, id] of structureCells(sb, yaw)) b.grid.set(at[0] + dx, at[1] + dy, at[2] + dz, b.set.index(id));
      expect(sortV(read(b.st, 0, 0, 0, 32, 32, 24)), `variante ${m.name} ${yaw}`).toEqual(sortV(read(a.st, 0, 0, 0, 32, 32, 24)));
    }
  });

  it('la puerta gira con la estructura: a 180 está en la fila de atrás', () => {
    const s = addStructure(set(), 'casa', house(), { yaws: [90, 180, 270] });
    expect(s.layouts[180]!.door).toEqual([1, 2, 0]);
    expect(s.layouts[90]!.door).toEqual([2, 1, 0]);
    expect(s.layouts[270]!.door).toEqual([0, 1, 0]);
  });

  it('clear (por defecto): las celdas de aire de la huella quedan vacías aunque antes hubiera tierra; sin clear, no', () => {
    for (const clear of [true, false]) {
      const w = world();
      w.grid.fill([0, 0, 0], [7, 7, 3], w.set.index('tierra'));
      const s = addStructure(w.set, 'casa', house());
      if (clear) placeStructure(w.grid, s, [1, 1, 0]);               // por defecto, clear
      else placeStructure(w.grid, s, [1, 1, 0], 0, { clear });
      expect(w.grid.get(2, 2, 0), `interior, clear ${clear}`).toBe(clear ? 0 : w.set.index('tierra'));
      expect(w.grid.get(2, 1, 0), `puerta, clear ${clear}`).toBe(clear ? 0 : w.set.index('tierra'));
      expect(w.grid.get(5, 5, 0)).toBe(w.set.index('tierra'));      // fuera de la huella, intacto
    }
  });

  it('structureCells con air: las celdas vacías de la caja van con ese id; un giro no pedido es un error', () => {
    const s = addStructure(set(), 'casa', house());
    const cells = structureCells(s, 0, { air: 'aire' });
    expect(cells.filter((c) => c[3] === 'aire').map((c) => c.slice(0, 3).join())).toEqual(['1,0,0', '1,1,0']);
    expect(cells.length).toBe(3 * 3 * 2);
    expect(() => structureCells(s, 90)).toThrow(/giro 90/);
  });
});

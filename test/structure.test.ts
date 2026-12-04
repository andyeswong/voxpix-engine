// Estructuras: un modelo grande partido en piezas de bloque (addStructure), puesto en la rejilla con su giro por celda
// (placeStructure) o sembrado como lista de celdas con variantes ya giradas (structureCells). Trocear y juntar da el
// modelo; las celdas vacías son aire; girar las piezas en la rejilla es lo mismo que girar el modelo entero y
// trocearlo, y lo mismo que poner la variante girada; la huella girada empieza en el ancla; clear vacía lo que había
import { describe, it, expect } from 'vitest';
import { Model, material, type Palette } from '../src/core';
import { StaticVoxels, WorldState } from '../src/world/state';
import { BlockSet, BlockGrid } from '../src/world/blocks';
import { addStructure, placeStructure, structureCells, pieceLight } from '../src/world/structure';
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

  // Con una rampa emisiva (un farol) en el set: la casa con una ventana encendida en la celda de la esquina (0, 0, 0)
  const LPAL: Palette = { ramps: [...PAL.ramps, { name: 'luz', colors: ['#806020', '#ffe080'], emissive: true }] };
  const litHouse = (): Model => {
    const m = new Model(LPAL, 'casa');
    for (const [x, y, z] of [...house().entries()]) m.set(x, y, z, material(0, 1));
    m.set(-6, -5, 2, material(3, 1)); m.set(-6, -4, 2, material(3, 1));          // dos vóxeles de luz en la pared de x -6
    return m;
  };
  const litWorld = () => {
    const s = new StaticVoxels(LPAL, 32, 32, 0, 23);
    const st = new WorldState(s, [], null), bs = new BlockSet('prueba', N, LPAL);
    return { st, grid: new BlockGrid(st, bs), set: bs };
  };

  it('una pieza con vóxeles de rampa emisiva emite una luz desde su centro, con su color; las demás no', () => {
    const w = litWorld();
    const s = addStructure(w.set, 'casa', litHouse());
    const lit = s.layouts[0]!.pieces.filter((p) => w.set.get(p.type).props.emits);
    expect(lit.map((p) => p.cell.join())).toEqual(['0,0,0']);
    const e = w.set.get(lit[0]!.type).props.emits!;
    expect(e.kind).toBe('lamp');
    expect(e.at).toEqual([0.5, 2, 2.5]);                           // (0, 1, 2) y (0, 2, 2) en la celda, con su medio
    expect(e.color).toEqual([1, 0xe0 / 0xff, 0x80 / 0xff]);
    expect(pieceLight([[0, 0, 0, material(0, 1)]], LPAL)).toBeNull();
    // Sin luz si se pide, y un emits a mano manda
    const w2 = litWorld(), s2 = addStructure(w2.set, 'casa', litHouse(), { light: false });
    expect(s2.layouts[0]!.pieces.filter((p) => w2.set.get(p.type).props.emits).length).toBe(0);
    const w3 = litWorld(), s3 = addStructure(w3.set, 'casa', litHouse(), { light: { kind: 'torch', radius: 40 } });
    expect(w3.set.get(s3.layouts[0]!.pieces[0]!.type).props.emits).toMatchObject({ kind: 'torch', radius: 40 });
    // El color de la luz, elegido: '#rrggbb' con el canal más alto a 1, o [r, g, b] tal cual; el sitio, el mismo
    const w4 = litWorld(), s4 = addStructure(w4.set, 'casa', litHouse(), { light: { color: '#8060c0' } });
    const e4 = w4.set.get(s4.layouts[0]!.pieces[0]!.type).props.emits!;
    expect(e4.color).toEqual([0x80 / 0xc0, 0x60 / 0xc0, 1]);
    expect(e4.at).toEqual([0.5, 2, 2.5]);
    const w5 = litWorld(), s5 = addStructure(w5.set, 'casa', litHouse(), { light: { color: [0.5, 0.25, 0.75] } });
    expect(w5.set.get(s5.layouts[0]!.pieces[0]!.type).props.emits!.color).toEqual([0.5, 0.25, 0.75]);
  });

  for (const yaw of [0, 90, 180, 270] as Yaw[]) it(`giro ${yaw}: puesta en la rejilla, su luz queda en el centro de sus vóxeles de luz en el mundo`, () => {
    const w = litWorld();
    const s = addStructure(w.set, 'casa', litHouse());
    placeStructure(w.grid, s, [2, 1, 1], yaw);
    const lights = [...w.st.lights];
    expect(lights.length).toBe(1);
    let n = 0, cx = 0, cy = 0, cz = 0;
    for (const [x, y, z, v] of w.st.solid.entries()) if (LPAL.ramps[(v - 1) >> 4]!.emissive) { n++; cx += x + 0.5; cy += y + 0.5; cz += z + 0.5; }
    expect(n).toBe(2);
    expect([lights[0]!.x, lights[0]!.y, lights[0]!.z]).toEqual([cx / n, cy / n, cz / n]);
  });

  // Luces en dos celdas, a los dos lados de la puerta: su centro cae en la celda de la puerta, que está vacía
  const twoLit = (): Model => {
    const m = litHouse();
    m.set(5, -5, 2, material(3, 1)); m.set(5, -4, 2, material(3, 1));             // otras dos en la pared de x 5
    return m;
  };
  it("light per 'structure': una sola luz, desde el centro de todos los vóxeles emisivos (en la pieza más cercana si su celda está vacía)", () => {
    const w = litWorld(), s = addStructure(w.set, 'casa', twoLit());
    expect(s.layouts[0]!.pieces.filter((p) => w.set.get(p.type).props.emits).length).toBe(2);
    const w2 = litWorld(), s2 = addStructure(w2.set, 'casa', twoLit(), { light: { per: 'structure', color: '#ffa040', intensity: 0.5 } });
    const lit = s2.layouts[0]!.pieces.filter((p) => w2.set.get(p.type).props.emits);
    expect(lit.length).toBe(1);
    const e = w2.set.get(lit[0]!.type).props.emits!;
    // (el centro, en la estructura: x (0,5 + 11,5) / 2, y (1,5 + 2,5) / 2, z 2,5; en la celda de la pieza que la lleva)
    const at = [e.at![0] + lit[0]!.cell[0] * N, e.at![1] + lit[0]!.cell[1] * N, e.at![2] + lit[0]!.cell[2] * N];
    expect(at).toEqual([6, 2, 2.5]);
    expect(lit[0]!.cell).not.toEqual([1, 0, 0]);                                 // la de la puerta, vacía
    expect(e).toMatchObject({ intensity: 0.5, color: [1, 0xa0 / 0xff, 0x40 / 0xff] });
  });

  for (const yaw of [0, 90, 180, 270] as Yaw[]) it(`light per 'structure', giro ${yaw}: puesta en la rejilla, una luz en el centro de sus vóxeles de luz en el mundo`, () => {
    const w = litWorld();
    const s = addStructure(w.set, 'casa', twoLit(), { light: { per: 'structure' } });
    placeStructure(w.grid, s, [2, 1, 1], yaw);
    const lights = [...w.st.lights];
    expect(lights.length).toBe(1);
    let n = 0, cx = 0, cy = 0, cz = 0;
    for (const [x, y, z, v] of w.st.solid.entries()) if (LPAL.ramps[(v - 1) >> 4]!.emissive) { n++; cx += x + 0.5; cy += y + 0.5; cz += z + 0.5; }
    expect(n).toBe(4);
    expect([lights[0]!.x, lights[0]!.y, lights[0]!.z]).toEqual([cx / n, cy / n, cz / n]);
  });
});

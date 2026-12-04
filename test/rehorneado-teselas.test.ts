// Un rehorneado grande (tras un giro, todo lo de la ventana cambiado) sale partido por teselas (RebakeShape.tile, por
// defecto REBAKE_TILE) y, con near, del centro hacia fuera: el recuadro del centro de la pantalla se publica antes que
// los de los bordes. Antes salía como UN recuadro de la ventana entera, que la cola pintaba en ~13 s con el velo de
// carga tapando toda su zona hasta acabar. Lo pintado es lo mismo que sin teselas
import { describe, it, expect } from 'vitest';
import { material, type Palette } from '../src/core';
import { StaticVoxels, WorldState } from '../src/world/state';
import { WorldView } from '../src/world/view';
import { bakeWorld, rebakeChangedJobs, REBAKE_TILE, type Baked } from '../src/world/bake';
import { FrameBudget } from '../src/view/budget';

const pal: Palette = { ramps: [{ name: 'p', colors: ['#202020', '#606060', '#a0a0a0'] }, { name: 'h', colors: ['#103010', '#307030', '#50a050'] }] };
const W = 256, D = 256;
function world(): { st: StaticVoxels; b: Baked } {
  const st = new StaticVoxels(pal, W, D, 0, 63);
  for (let y = 0; y < D; y++) for (let x = 0; x < W; x++) {
    const h = 20 + ((x * 7 + y * 3) % 9);
    for (let z = 0; z < h; z++) st.set(x, y, z, material(z === h - 1 ? 1 : 0, (x + y + z) % 3));
  }
  return { st, b: bakeWorld(new WorldView(new WorldState(st, [], null), 0).bakeable(), { topZ: 64, incline: 0.5, outline: 'both', sky: true }) };
}
const SHAPE = { band: 16, rows: 64, merge: true };
// Todo cambiado (como tras un giro) y rehorneado por la cola, una unidad por llamada; el cuadro en que se publica cada
// recuadro (no los del cielo)
function run(tile?: number): { b: Baked; at: Array<{ frame: number; x0: number; y0: number; x1: number; y1: number }>; rects: number } {
  const { st, b } = world();
  for (let c = 0; c < st.cols * st.rows; c++) st.touch(c);
  const jobs = rebakeChangedJobs(b, [], { near: { x: W / 2, y: D / 2 }, shape: { ...SHAPE, ...(tile !== undefined ? { tile } : {}) } });
  // (un reloj que avanza 0,4 ms en cada consulta: en cada cuadro caben unas pocas llamadas, por prioridad, como con el
  // plazo de verdad; y cada trabajo, con el plazo ya vencido para su reloj, hace una unidad por llamada. Determinista)
  let t = 0;
  const budget = new FrameBudget(2, () => (t += 0.4), { ms: 2, below: 64 });
  for (const j of jobs) budget.push(j);
  const at: Array<{ frame: number; x0: number; y0: number; x1: number; y1: number }> = [];
  let seen = b.published.serial;
  for (let f = 0; f < 20000 && budget.pending; f++) {
    budget.run();
    for (const r of b.published.rects) if (r.serial > seen && !r.sky) at.push({ frame: f, ...r });
    seen = b.published.serial;
  }
  expect(budget.pending).toBe(0);
  return { b, at, rects: jobs.filter((j) => j.key.startsWith('rect:')).length };
}
// El primer cuadro en que se publicó un recuadro que cubre el píxel del punto (x, y) del mundo, en su suelo
const firstAt = (b: Baked, at: ReturnType<typeof run>['at'], x: number, y: number) => {
  const [px, py] = b.cam.project(x, y, b.source.height[y * W + x]!);
  return Math.min(...at.filter((r) => px >= r.x0 && px <= r.x1 && py >= r.y0 && py <= r.y1).map((r) => r.frame));
};

describe('rehorneado por teselas, del centro hacia fuera', () => {
  it('por defecto sale partido, y el centro se publica antes que los bordes; lo pintado, lo mismo que sin teselas', () => {
    expect(REBAKE_TILE).toBeGreaterThan(0);
    const { b, at, rects } = run();
    expect(rects).toBeGreaterThan(4);
    const centre = firstAt(b, at, W / 2, D / 2);
    for (const [x, y] of [[8, 8], [W - 8, 8], [8, D - 8], [W - 8, D - 8]] as const) expect(centre, `${x},${y}`).toBeLessThan(firstAt(b, at, x, y));
    // Sin teselas (tile 0): un solo recuadro de todo, como antes; la misma imagen
    const one = run(0);
    expect(one.rects).toBe(1);
    let differ = 0;
    for (let i = 0; i < b.rgba.length; i++) if (b.rgba[i] !== one.b.rgba[i]) differ++;
    expect(differ).toBe(0);
  });
});

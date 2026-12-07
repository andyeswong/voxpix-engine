// Un rehorneado grande (tras un giro, todo lo de la ventana cambiado) sale partido por teselas (RebakeShape.tile, por
// defecto REBAKE_TILE) y, con near, del centro hacia fuera: el recuadro del centro de la pantalla se publica antes que
// los de los bordes. Antes salía como UN recuadro de la ventana entera, que la cola pintaba en ~13 s con el velo de
// carga tapando toda su zona hasta acabar. Lo pintado es lo mismo que sin teselas
import { describe, it, expect } from 'vitest';
import { material, type Palette } from '../src/core';
import { StaticVoxels, WorldState } from '../src/world/state';
import { WorldView } from '../src/world/view';
import { bakeWorld, rebakeChangedJobs, rebakeJobs, REBAKE_TILE, type Baked } from '../src/world/bake';
import { FrameBudget } from '../src/view/budget';
import { BlockSet, type VoxsetFile } from '../src/world/blocks';
import { LiveWindow, STILL_UPDATES, type Trozo } from '../src/world/live';
import { type RegionSpec } from '../src/world/regiongen';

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

  it('tras girar (turnTo), la ventana rehornea lo demás del giro nuevo desde el objetivo hacia fuera', () => {
    const B = 8, ids = ['piedra', 'tierra', 'hierba'];
    const p2: Palette = { ramps: ids.map((name, i) => ({ name, colors: [`#${(30 + i * 20).toString(16)}2020`, `#${(40 + i * 20).toString(16)}3030`] })) };
    const cube = (r: number): Array<[number, number, number, number]> => { const o: Array<[number, number, number, number]> = []; for (let z = 0; z < B; z++) for (let y = 0; y < B; y++) for (let x = 0; x < B; x++) o.push([x, y, z, material(r, (x + y + z) % 2)]); return o; };
    const set = BlockSet.fromJSON({ format: 'voxpix-set', version: 1, name: 't', size: B, palette: p2, blocks: ids.map((id, i) => ({ id, voxels: cube(i) })) } as unknown as VoxsetFile);
    const spec: RegionSpec = { seed: 2, width: 48, depth: 48, height: 8, surface: { base: 4, amplitude: 2, scale: 6 }, strata: [{ material: set.index('hierba'), depth: 1 }, { material: set.index('tierra'), depth: 1 }, { material: set.index('piedra') }] };
    const TV = 4 * B;
    const win = new LiveWindow({ blocks: set, spec, nx: 5, ny: 5, chunk: 4, center: [0, 0] as Trozo, margin: 1, bake: { incline: 0.5, sky: true, outline: 'both' }, viewport: [64, 40] });
    let t = 0;
    const budget = new FrameBudget(2, () => (t += 0.4), { ms: 2, below: 64 });
    const x = TV / 2, y = TV / 2;
    for (let k = 0; k < 4000 && (win.busy || budget.pending); k++) { win.update(x, y, budget); budget.run(); }
    win.turnTo(1);
    const at: Array<{ frame: number; x0: number; y0: number; x1: number; y1: number }> = [];
    let b: Baked | null = null, seen = 0;
    for (let f = 0; f < 40000 && (f < 5 || win.busy || budget.pending); f++) {
      win.update(x, y, budget); budget.run();
      if (win.quarter !== 1) continue;
      if (b !== win.baked) { b = win.baked; seen = b.published.serial; }
      for (const r of b.published.rects) if (r.serial > seen && !r.sky) at.push({ frame: f, ...r });
      seen = b.published.serial;
    }
    expect(win.quarter).toBe(1);
    expect(at.length).toBeGreaterThan(4);
    // El objetivo en la imagen girada, y las esquinas de la imagen
    const vs = b!.source, [lx, ly] = win.toLocal(x, y), [vx, vy] = win.view.camera.pointToView(lx, ly);
    const first = (px: number, py: number) => Math.min(...at.filter((r) => px >= r.x0 && px <= r.x1 && py >= r.y0 && py <= r.y1).map((r) => r.frame));
    const [cx, cy] = b!.cam.project(vx, vy, vs.height[Math.floor(vy) * vs.width + Math.floor(vx)]!);
    const c0 = first(Math.round(cx), Math.round(cy));
    const far = [[4, 4], [vs.width - 5, 4], [4, vs.depth - 5], [vs.width - 5, vs.depth - 5]].map(([qx, qy]) => {
      const [px, py] = b!.cam.project(qx!, qy!, vs.height[qy! * vs.width + qx!]!);
      return first(Math.round(px), Math.round(py));
    }).filter((f) => Number.isFinite(f));
    expect(far.length).toBeGreaterThan(0);
    for (const f of far) expect(c0).toBeLessThanOrEqual(f);
    expect(Math.max(...far)).toBeGreaterThan(c0);
  });

  it('pedido otra vez antes de acabar (cada trozo que se escribe vuelve a pedir sus teselas): el sustituido no deja ficha', () => {
    const { st, b } = world();
    const all = Array.from({ length: st.cols * st.rows }, (_, c) => c);
    // (lo mismo dos veces: las teselas salen otra vez, con la misma clave)
    const first = rebakeJobs(b, all, []), second = rebakeJobs(b, all, []);
    expect(first.some((j) => second.some((k) => k.key === j.key))).toBe(true);
    for (const jobs of [second, first]) for (const j of jobs) while (!j.dead?.() && !j.run(Infinity));
    expect(b.pendingPlans?.size ?? 0).toBe(0);
  });

  it("quieto (STILL_UPDATES updates en el mismo sitio), lo que la ventana encoló andando vuelve a la cola con prioridad: 'near' en la cercana, 'order' en la de lo demás, false (por defecto) nada; andando y con paradas cortas, sin ella", () => {
    const B = 8, ids = ['piedra', 'tierra', 'hierba'];
    const p2: Palette = { ramps: ids.map((name, i) => ({ name, colors: [`#${(30 + i * 20).toString(16)}2020`, `#${(40 + i * 20).toString(16)}3030`] })) };
    const cube = (r: number): Array<[number, number, number, number]> => { const o: Array<[number, number, number, number]> = []; for (let z = 0; z < B; z++) for (let y = 0; y < B; y++) for (let x = 0; x < B; x++) o.push([x, y, z, material(r, (x + y + z) % 2)]); return o; };
    const set = BlockSet.fromJSON({ format: 'voxpix-set', version: 1, name: 't', size: B, palette: p2, blocks: ids.map((id, i) => ({ id, voxels: cube(i) })) } as unknown as VoxsetFile);
    const spec: RegionSpec = { seed: 2, width: 48, depth: 48, height: 8, surface: { base: 4, amplitude: 2, scale: 6 }, strata: [{ material: set.index('hierba'), depth: 1 }, { material: set.index('tierra'), depth: 1 }, { material: set.index('piedra') }] };
    const TV = 4 * B, BELOW = 64;
    const scenario = (mode?: 'order' | 'near' | false) => {
      const win = new LiveWindow({ blocks: set, spec, nx: 5, ny: 5, chunk: 4, center: [0, 0] as Trozo, margin: 1, bake: { incline: 0.5, sky: true, outline: 'both' }, viewport: [64, 40] });
      if (mode !== undefined) win.stillRebake = mode;
      const budget = new FrameBudget(1e6);
      let x = TV / 2, y = TV / 2;
      for (let k = 0; k < 4000 && (win.busy || budget.pending); k++) { win.update(x, y, budget); budget.run(); }
      // Lo que la ventana encola de recuadros, con su prioridad, en cada update; desde aquí, una cola por pasos (una unidad
      // por llamada: queda trabajo al pararse)
      let pushed: Array<number | undefined> = [];
      const step = new FrameBudget(1, () => -1e12, { ms: 1, below: BELOW });
      const spy = { near: step.near, push: (j: { key: string; priority?: number }) => { if (/(?:^|\/)rect:/.test(j.key)) pushed.push(j.priority); step.push(j as never); } };
      const up = () => { pushed = []; win.update(x, y, spy); return pushed; };
      // Andando, con paradas cortas (el personaje se mueve en su tick: updates seguidos en el mismo sitio)
      const walking: Array<number | undefined> = [];
      for (let s = 0; s < 16; s++) { x += TV / 8; y += TV / 8; walking.push(...up()); step.run(); for (let k = 0; k < 3; k++) { walking.push(...up()); step.run(); } }
      const left = step.pending;
      // Un paso más (la cuenta de quieto empieza aquí); quieto hasta STILL_UPDATES
      x += TV / 8; y += TV / 8; up();
      const quiet: Array<number | undefined> = [];
      for (let k = 1; k < STILL_UPDATES; k++) quiet.push(...up());
      return { walking, left, quiet, still: up() };
    };
    for (const mode of [undefined, 'near', 'order', false] as const) {
      const r = scenario(mode), tag = String(mode);
      expect(r.walking.length, tag).toBeGreaterThan(0);
      expect(r.walking.every((p) => p === undefined), tag).toBe(true);
      expect(r.left, tag).toBeGreaterThan(0);
      expect(r.quiet.every((p) => p === undefined), tag).toBe(true);
      if (mode === false || mode === undefined) { expect(r.still, tag).toEqual([]); continue; }        // (false, el de por defecto)
      expect(r.still.length, tag).toBeGreaterThan(0);
      expect(r.still.every((p) => p !== undefined), tag).toBe(true);
      // 'order': todos en la fase de lo demás; 'near': alguno en la cercana
      if (mode === 'order') expect(r.still.every((p) => p! >= BELOW), tag).toBe(true);
      else expect(r.still.some((p) => p! < BELOW), tag).toBe(true);
    }
  });

  it('win.still (de solo lectura): falso andando y con paradas cortas, verdadero tras STILL_UPDATES updates en el mismo sitio', () => {
    const B = 8, ids = ['piedra', 'tierra', 'hierba'];
    const p2: Palette = { ramps: ids.map((name, i) => ({ name, colors: [`#${(30 + i * 20).toString(16)}2020`, `#${(40 + i * 20).toString(16)}3030`] })) };
    const cube = (r: number): Array<[number, number, number, number]> => { const o: Array<[number, number, number, number]> = []; for (let z = 0; z < B; z++) for (let y = 0; y < B; y++) for (let x = 0; x < B; x++) o.push([x, y, z, material(r, (x + y + z) % 2)]); return o; };
    const set = BlockSet.fromJSON({ format: 'voxpix-set', version: 1, name: 't', size: B, palette: p2, blocks: ids.map((id, i) => ({ id, voxels: cube(i) })) } as unknown as VoxsetFile);
    const spec: RegionSpec = { seed: 2, width: 48, depth: 48, height: 8, surface: { base: 4, amplitude: 2, scale: 6 }, strata: [{ material: set.index('hierba'), depth: 1 }, { material: set.index('tierra'), depth: 1 }, { material: set.index('piedra') }] };
    const win = new LiveWindow({ blocks: set, spec, nx: 5, ny: 5, chunk: 4, center: [0, 0] as Trozo, margin: 1, bake: { incline: 0.5, sky: true, outline: 'both' } });
    const budget = new FrameBudget(1e6);
    let x = 16;
    const seen: boolean[] = [];
    for (let s = 0; s < 6; s++) { x += 1; for (let k = 0; k < 4; k++) { win.update(x, 16, budget); seen.push(win.still); } }
    expect(seen.every((v) => !v)).toBe(true);
    for (let k = 1; k < STILL_UPDATES - 3; k++) { win.update(x, 16, budget); expect(win.still).toBe(false); }
    win.update(x, 16, budget);
    expect(win.still).toBe(true);
    x += 1; win.update(x, 16, budget);
    expect(win.still).toBe(false);
    // (de solo lectura: asignarlo no hace nada en un getter sin setter, y TypeScript no deja)
    expect(Object.getOwnPropertyDescriptor(LiveWindow.prototype, 'still')?.set).toBeUndefined();
  });
});

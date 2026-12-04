// Un rehorneado grande (tras un giro, todo lo de la ventana cambiado) sale partido en columnas de la imagen
// (RebakeShape.tile, por defecto REBAKE_TILE), sin recuadros que se pisen, y, con near, del centro hacia fuera. Antes salía
// como UN recuadro de la ventana entera, que la cola pintaba en ~13 s con el velo de carga tapando toda su zona hasta
// acabar. Lo pintado es lo mismo que sin columnas
import { describe, it, expect } from 'vitest';
import { material, type Palette } from '../src/core';
import { StaticVoxels, WorldState } from '../src/world/state';
import { WorldView } from '../src/world/view';
import { bakeWorld, rebakeChangedJobs, rebakeJobs, REBAKE_TILE, type Baked } from '../src/world/bake';
import { FrameBudget } from '../src/view/budget';
import { BlockSet, type VoxsetFile } from '../src/world/blocks';
import { LiveWindow, type Trozo } from '../src/world/live';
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
function run(tile?: number, only?: (cx: number, cy: number) => boolean): { b: Baked; at: Array<{ frame: number; x0: number; y0: number; x1: number; y1: number }>; rects: number; overlap: number } {
  const { st, b } = world();
  // (todo, o solo los trozos de only, enteros y con postes en el borde de cada uno, sobre el suelo: el cielo de los trozos
  // de alrededor cambia también)
  for (let c = 0; c < st.cols * st.rows; c++) {
    const cx = c % st.cols, cy = Math.floor(c / st.cols);
    if (!only) st.touch(c);
    else if (only(cx, cy)) { for (const [x, y] of [[0, 8], [15, 8], [8, 0], [8, 15]] as const) for (let z = 29; z < 33; z++) st.set(cx * 16 + x, cy * 16 + y, z, material(0, 1)); st.touch(c); }
  }
  const jobs = rebakeChangedJobs(b, [], { near: { x: W / 2, y: D / 2 }, shape: { ...SHAPE, ...(tile !== undefined ? { tile } : {}) } });
  // (un reloj que avanza 0,4 ms en cada consulta: en cada cuadro caben unas pocas llamadas, por prioridad, como con el
  // plazo de verdad; y cada trabajo, con el plazo ya vencido para su reloj (performance.now), hace una unidad por llamada.
  // Empieza muy atrás: desde 0, tras miles de cuadros alcanzaba al reloj de verdad y lo que cabía por llamada dependía de
  // la máquina. Determinista)
  let t = -1e12;
  // (las fases como en un juego: 3 ms lo demás, 8 ms lo cercano)
  const budget = new FrameBudget(3, () => (t += 0.4), { ms: 8, below: 64 });
  for (const j of jobs) budget.push(j);
  const at: Array<{ frame: number; x0: number; y0: number; x1: number; y1: number }> = [];
  let seen = b.published.serial;
  for (let f = 0; f < 20000 && budget.pending; f++) {
    budget.run();
    for (const r of b.published.rects) if (r.serial > seen && !r.sky) at.push({ frame: f, ...r });
    seen = b.published.serial;
  }
  expect(budget.pending).toBe(0);
  // (los recuadros, de sus claves: que no se pisen. Cada uno pinta todo lo que cae en él: lo pisado se pinta dos veces)
  const rs = jobs.filter((j) => j.key.startsWith('rect:')).map((j) => j.key.slice(5).split('#')[0]!.split(',').map(Number) as [number, number, number, number]);
  let area = 0;
  const cover = new Uint8Array(b.width * b.height);
  for (const [x0, y0, x1, y1] of rs) { area += (x1 - x0 + 1) * (y1 - y0 + 1); for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) cover[y * b.width + x] = 1; }
  let union = 0;
  for (const c of cover) union += c;
  return { b, at, rects: rs.length, overlap: area / union };
}
// El primer cuadro en que se publicó un recuadro que cubre el píxel del punto (x, y) del mundo, en su suelo
const firstAt = (b: Baked, at: ReturnType<typeof run>['at'], x: number, y: number) => {
  const [px, py] = b.cam.project(x, y, b.source.height[y * W + x]!);
  return Math.min(...at.filter((r) => px >= r.x0 && px <= r.x1 && py >= r.y0 && py <= r.y1).map((r) => r.frame));
};

describe('rehorneado por teselas, del centro hacia fuera', () => {
  it('por defecto sale partido, y el centro se publica antes que los bordes; lo pintado, lo mismo que sin teselas', () => {
    expect(REBAKE_TILE).toBeGreaterThan(0);
    const { b, at, rects, overlap } = run();
    expect(rects).toBeGreaterThan(4);
    // Partido en la imagen, no por trozos: los recuadros no se pisan (por teselas de trozos, la proyección de cada una
    // llegaba hasta lo alto y se pintaba de 2,5 a 3,8 veces la ventana)
    expect(overlap).toBe(1);
    const centre = firstAt(b, at, W / 2, D / 2);
    // (no detrás de ninguna esquina: con esta cola, que da una unidad por llamada, columnas del mismo tamaño acaban a la
    // vez; el orden del objetivo hacia fuera lo prueba el giro, abajo)
    const corners = [[8, 8], [W - 8, 8], [8, D - 8], [W - 8, D - 8]].map(([x, y]) => firstAt(b, at, x!, y!));
    for (const c of corners) expect(centre).toBeLessThanOrEqual(c);
    // Sin teselas (tile 0): un solo recuadro de todo, como antes; la misma imagen
    const one = run(0);
    expect(one.rects).toBe(1);
    let differ = 0;
    for (let i = 0; i < b.rgba.length; i++) if (b.rgba[i] !== one.b.rgba[i]) differ++;
    // (y el cielo, la cara y el pick de cada píxel: el cielo de cada columna llega al borde de lo cambiado, no más)
    for (let i = 0; i < b.width * b.height; i++) if (b.sky![i] !== one.b.sky![i] || b.face[i] !== one.b.face[i] || !(b.pick[i] === one.b.pick[i] || (Number.isNaN(b.pick[i]!) && Number.isNaN(one.b.pick[i]!)))) differ++;
    expect(differ).toBe(0);
    // Solo un bloque del centro (con borde dentro de la imagen: el cielo de alrededor de lo cambiado, también)
    const mid = (cx: number, cy: number) => cx >= 4 && cx < 12 && cy >= 4 && cy < 12;
    const part = run(undefined, mid), whole = run(0, mid);
    expect(part.rects).toBeGreaterThan(1);
    let d2 = 0;
    for (let i = 0; i < part.b.width * part.b.height; i++) if (part.b.sky![i] !== whole.b.sky![i] || part.b.rgba[i * 4] !== whole.b.rgba[i * 4]) d2++;
    expect(d2).toBe(0);
  });

  it('tras girar (turnTo), la ventana rehornea lo demás del giro nuevo desde el objetivo hacia fuera', () => {
    const B = 8, ids = ['piedra', 'tierra', 'hierba'];
    const p2: Palette = { ramps: ids.map((name, i) => ({ name, colors: [`#${(30 + i * 20).toString(16)}2020`, `#${(40 + i * 20).toString(16)}3030`] })) };
    const cube = (r: number): Array<[number, number, number, number]> => { const o: Array<[number, number, number, number]> = []; for (let z = 0; z < B; z++) for (let y = 0; y < B; y++) for (let x = 0; x < B; x++) o.push([x, y, z, material(r, (x + y + z) % 2)]); return o; };
    const set = BlockSet.fromJSON({ format: 'voxpix-set', version: 1, name: 't', size: B, palette: p2, blocks: ids.map((id, i) => ({ id, voxels: cube(i) })) } as unknown as VoxsetFile);
    const spec: RegionSpec = { seed: 2, width: 48, depth: 48, height: 8, surface: { base: 4, amplitude: 2, scale: 6 }, strata: [{ material: set.index('hierba'), depth: 1 }, { material: set.index('tierra'), depth: 1 }, { material: set.index('piedra') }] };
    const TV = 4 * B;
    const win = new LiveWindow({ blocks: set, spec, nx: 5, ny: 5, chunk: 4, center: [0, 0] as Trozo, margin: 1, bake: { incline: 0.5, sky: true, outline: 'both' }, viewport: [64, 40] });
    let t = -1e12;                                          // (muy atrás, como el de arriba)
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
    expect(at.length).toBeGreaterThan(2);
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

  it('pedido otra vez antes de acabar (cada trozo que se escribe vuelve a pedir sus celdas): el sustituido no deja ficha', () => {
    const { st, b } = world();
    const all = Array.from({ length: st.cols * st.rows }, (_, c) => c);
    const half = all.filter((c) => c % st.cols < st.cols / 2);
    // (la mitad y luego todo: las celdas de la mitad salen otra vez, con la misma clave y otros trozos)
    const first = rebakeJobs(b, half, []), second = rebakeJobs(b, all, []);
    expect(first.filter((j) => j.key.startsWith('sky:')).some((j) => second.some((k) => k.key === j.key))).toBe(true);
    for (const jobs of [second, first]) for (const j of jobs) while (!j.dead?.() && !j.run(Infinity));
    expect(b.pendingPlans?.size ?? 0).toBe(0);
  });

  // Un mundo de bloques para la ventana viva
  const B = 8, ids = ['piedra', 'tierra', 'hierba'];
  const p2: Palette = { ramps: ids.map((name, i) => ({ name, colors: [`#${(30 + i * 20).toString(16)}2020`, `#${(40 + i * 20).toString(16)}3030`] })) };
  const cube = (r: number): Array<[number, number, number, number]> => { const o: Array<[number, number, number, number]> = []; for (let z = 0; z < B; z++) for (let y = 0; y < B; y++) for (let x = 0; x < B; x++) o.push([x, y, z, material(r, (x + y + z) % 2)]); return o; };
  const blocks = BlockSet.fromJSON({ format: 'voxpix-set', version: 1, name: 't', size: B, palette: p2, blocks: ids.map((id, i) => ({ id, voxels: cube(i) })) } as unknown as VoxsetFile);
  const spec: RegionSpec = { seed: 2, width: 48, depth: 48, height: 8, surface: { base: 4, amplitude: 2, scale: 6 }, strata: [{ material: blocks.index('hierba'), depth: 1 }, { material: blocks.index('tierra'), depth: 1 }, { material: blocks.index('piedra') }] };
  const TV = 4 * B;
  const liveWin = (extra: { rebakeNear?: 'always' | 'turn' } = {}) => new LiveWindow({ blocks, spec, nx: 5, ny: 5, chunk: 4, center: [0, 0] as Trozo, margin: 1, bake: { incline: 0.5, sky: true, outline: 'both' }, viewport: [64, 40], ...extra });
  type Pushed = { key: string; priority?: number; run(d: number): boolean };

  it('al andar, la ventana encola lo que rehornea del objetivo hacia fuera y sin prioridad (en la fase de lo demás, como sin near); al pararse, con la suya', () => {
    const win = liveWin();
    const budget = new FrameBudget(1e6);
    let x = TV / 2, y = TV / 2;
    for (let k = 0; k < 4000 && (win.busy || budget.pending); k++) { win.update(x, y, budget); budget.run(); }
    // Lo encolado en cada update: el orden, la prioridad y la distancia de cada recuadro al objetivo en la imagen
    const calls: Array<Array<{ pri?: number; d: number }>> = [];
    let call: Array<{ pri?: number; d: number }> = [];
    const spy = { push: (j: Pushed) => {
      const m = /(?:^|\/)rect:(\d+),(\d+),(\d+),(\d+)/.exec(j.key);
      if (m) {
        const [lx, ly] = win.toLocal(x, y), [vx, vy] = win.view.camera.pointToView(lx, ly);
        const cx = Math.max(+m[1]!, Math.min(+m[3]!, vx)), cy = Math.max(+m[2]!, Math.min(+m[4]!, vy));
        call.push({ pri: j.priority, d: Math.hypot(cx - vx, cy - vy) });
      }
      budget.push(j as never);
    } };
    const up = () => { call = []; win.update(x, y, spy); if (call.length) calls.push(call); };
    // (en diagonal: entran a la vez una franja al este y otra al norte, dos recuadros a distinta distancia)
    for (let s = 0; s < 24; s++) { x += TV / 8; y += TV / 8; up(); budget.run(); }
    const all = calls.flat();
    expect(all.length).toBeGreaterThan(4);
    // Sin prioridad: la cola los deja detrás de lo que la lleva (la sección, lo cercano del juego)
    expect(all.every((g) => g.pri === undefined)).toBe(true);
    // Del objetivo hacia fuera dentro de cada update: uno más cercano no va detrás de uno más lejano
    let wrong = 0, pairs = 0;
    for (const c of calls) for (let i = 0; i < c.length; i++) for (let k = i + 1; k < c.length; k++) if (Math.abs(c[i]!.d - c[k]!.d) > 16) { pairs++; if (c[i]!.d > c[k]!.d) wrong++; }
    expect(pairs).toBeGreaterThan(0);
    expect(wrong).toBe(0);
    // Parado: lo encolado andando que no acabó vuelve a la cola con su prioridad (su distancia: la fase cercana)
    x += TV / 8; y += TV / 8; up();                                             // un paso más, sin correr la cola
    const left = budget.pending;
    calls.length = 0;
    up();                                                                       // quieto
    const stop = calls.flat();
    expect(left).toBeGreaterThan(0);
    expect(stop.length).toBeGreaterThan(0);
    expect(stop.every((g) => g.pri !== undefined)).toBe(true);
  });
});

// Lo pendiente del rehorneado (Baked.pendingPlans): cuando la cola se vacía no queda nada. Un recuadro sustituido por
// otro de su clave, descartado o matado al correrse la ventana deja su ficha y su ocupado al acabar (settle), no solo al
// publicar: si no, quedaban huérfanas para siempre y el velo de carga contaba lo que cubrían como sin hornear (tras un
// giro, las nubes tapaban casi toda la pantalla aunque debajo estaba todo horneado)
import { describe, it, expect } from 'vitest';
import { material, type Palette } from '../src/core';
import { type RegionSpec } from '../src/world/regiongen';
import { BlockSet, type VoxsetFile } from '../src/world/blocks';
import { FrameBudget } from '../src/view/budget';
import { LiveWindow, type Trozo } from '../src/world/live';
import { rebakeChangedJobs, rebakeJobs, bakeWorld, renderRect, type Baked, type RemoteRects } from '../src/world/bake';
import { StaticVoxels, WorldState } from '../src/world/state';
import { WorldView } from '../src/world/view';

const B = 8, ids = ['piedra', 'tierra', 'hierba', 'tronco', 'hojas'];
const pal: Palette = { ramps: ids.map((name, i) => ({ name, colors: [`#${(30 + i * 20).toString(16)}2020`, `#${(40 + i * 20).toString(16)}3030`] })) };
const cube = (r: number): Array<[number, number, number, number]> => { const o: Array<[number, number, number, number]> = []; for (let z = 0; z < B; z++) for (let y = 0; y < B; y++) for (let x = 0; x < B; x++) o.push([x, y, z, material(r, (x + y + z) % 2)]); return o; };
const set = BlockSet.fromJSON({ format: 'voxpix-set', version: 1, name: 't', size: B, palette: pal, blocks: ids.map((id, i) => ({ id, voxels: cube(i) })) } as unknown as VoxsetFile);
const T = (id: string) => set.index(id);
const SPEC: RegionSpec = {
  seed: 3, width: 48, depth: 48, height: 8,
  surface: { base: 4, amplitude: 2, scale: 6 },
  strata: [{ material: T('hierba'), depth: 1 }, { material: T('tierra'), depth: 1 }, { material: T('piedra') }],
  scatter: [{ on: [T('hierba')], density: 0.05, spacing: 3, structure: [[0, 0, 1, T('tronco')], [0, 0, 2, T('tronco')], [0, 0, 3, T('hojas')]] }],
};
const TB = 4, TV = TB * B;
const OPTS = { incline: 0.5, sky: true, outline: 'both' as const };
// Una cola sin reloj: cada trabajo, una unidad por llamada (el mismo orden en cualquier máquina)
const stepBudget = () => new FrameBudget(1, () => -1e12, { ms: 1, below: 64 });
const pending = (b: Baked) => b.pendingPlans?.size ?? 0;

describe('lo pendiente del rehorneado no queda huérfano', () => {
  // Quien pinta fuera, como el horno en un worker: lo pedido llega a los `delay` cuadros (pintado con el horneado de cuando
  // llega). Así un recuadro espera varios cuadros, y entre medias le pueden salir otros de su clave
  let now = 0;                                              // el reloj de cuadros (lo sube cada cuadro)
  const remoteFor = (delay: number) => (b: Baked): RemoteRects => ({
    ask(rect) {
      const at = now;
      return { result: () => (now - at >= delay ? renderRect(b, rect) : null), ready: () => now - at >= delay };
    },
  });
  const run = (moves: (s: number) => { x: number; y: number; turn?: 0 | 1 | 2 | 3 }, delay = 0) => {
    const win = new LiveWindow({ blocks: set, spec: SPEC, nx: 5, ny: 5, chunk: TB, center: [0, 0] as Trozo, margin: 1, bake: OPTS, viewport: [64, 40] });
    if (delay) win.setRemote(remoteFor(delay));
    const budget = stepBudget();
    // El juego: cada cuadro, update y lo cambiado en el giro de ahora a la cola
    const frame = (x: number, y: number) => { now++; win.update(x, y, budget); for (const j of rebakeChangedJobs(win.baked, win.view.bakeable().lights)) budget.push(j); budget.run(); };
    let x = TV / 2, y = TV / 2;
    for (let s = 0; s < 40; s++) {
      const m = moves(s);
      x = m.x; y = m.y;
      if (m.turn !== undefined) win.turnTo(m.turn);
      frame(x, y);
    }
    // Quieto hasta que la cola se vacía
    for (let k = 0; k < 20000 && (win.busy || budget.pending); k++) frame(x, y);
    expect([win.busy, budget.pending]).toEqual([false, 0]);
    return win;
  };

  it('tras girar (turnTo, también cambiando de destino en el fundido) y con la cola vacía, nada pendiente', () => {
    const win = run((s) => ({ x: TV / 2, y: TV / 2, ...(s === 2 ? { turn: 1 as const } : s === 4 ? { turn: 2 as const } : s === 20 ? { turn: 3 as const } : {}) }));
    expect(pending(win.baked)).toBe(0);
  });

  it('con lo pedido fuera (como el horno en un worker): tras girar y tras andar, con la cola vacía, nada pendiente', () => {
    const turn = run((s) => ({ x: TV / 2, y: TV / 2, ...(s === 2 ? { turn: 1 as const } : s === 4 ? { turn: 2 as const } : s === 20 ? { turn: 3 as const } : {}) }), 4);
    expect(pending(turn.baked)).toBe(0);
    const walk = run((s) => ({ x: TV / 2 + Math.min(s, 24) * (TV / 8), y: TV / 2 + Math.max(0, s - 24) * (TV / 8) }), 4);
    expect(pending(walk.baked)).toBe(0);
  });

  it('tras andar (sin girar) y con la cola vacía, nada pendiente', () => {
    const win = run((s) => ({ x: TV / 2 + Math.min(s, 24) * (TV / 8), y: TV / 2 + Math.max(0, s - 24) * (TV / 8) }));
    expect(win.tx0).toBeGreaterThan(-2);
    expect(pending(win.baked)).toBe(0);
  });

  // Un mundo de 64 x 64 con un suelo y una torre, horneado; c, el trozo de la torre
  const small = () => {
    const st = new StaticVoxels(pal, 64, 64, 0, 31);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) st.set(x, y, 0, material(0, 1));
    for (let z = 1; z < 12; z++) st.set(20, 20, z, material(1, 1));
    const b = bakeWorld(new WorldView(new WorldState(st, [], null), 0).bakeable(), { topZ: 32, ...OPTS });
    return { b, c: Math.floor(20 / 16) * st.cols + Math.floor(20 / 16) };
  };
  const drain = (jobs: ReadonlyArray<{ run(deadline: number): boolean }>) => { for (const j of jobs) while (!j.run(Infinity)); };

  it('un recuadro sustituido por otro de su clave no deja su ficha', () => {
    const { b, c } = small();
    const first = rebakeJobs(b, [c], []);
    expect(pending(b)).toBeGreaterThan(0);
    const second = rebakeJobs(b, [c], []);                  // la misma clave: sustituye al primero
    drain(second); drain(first);
    expect(pending(b)).toBe(0);
    expect(b.rectsBusy?.size ?? 0).toBe(0);
  });

  it('un recuadro descartado (su tanda caducó) tampoco', () => {
    const { b, c } = small();
    const jobs = rebakeJobs(b, [c], []);
    b.rebakeEpoch = (b.rebakeEpoch ?? 0) + 1;
    drain(jobs);
    expect(pending(b)).toBe(0);
    expect(b.rectsBusy?.size ?? 0).toBe(0);
  });
});

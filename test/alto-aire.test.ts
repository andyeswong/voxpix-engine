// Un mundo alto con mucho aire encima: la ventana viva anda y las cajas de lo cambiado de los trozos que carga, que
// entran o que bordean llegan hasta lo más alto que hay (StaticVoxels.contentTop), no hasta zMax, así que el aire de
// encima no se rehornea; y lo horneado sigue siendo lo mismo que una ventana hecha de nuevo en ese sitio
import { describe, it, expect } from 'vitest';
import { material, type Palette } from '../src/core';
import { type RegionSpec } from '../src/world/regiongen';
import { BlockSet, type VoxsetFile } from '../src/world/blocks';
import { FrameBudget } from '../src/view/budget';
import { LiveWindow, type Trozo } from '../src/world/live';
import type { Baked } from '../src/world/bake';
import { StaticVoxels } from '../src/world/state';
import { bakeWorld } from '../src/world/bake';
import { sectionAround, sectionLayer, sectionRows } from '../src/world/section';
import { WorldState } from '../src/world/state';
import { WorldView } from '../src/world/view';

const B = 8, ids = ['piedra', 'tierra', 'hierba', 'tronco', 'hojas'];
const pal: Palette = { ramps: ids.map((name, i) => ({ name, colors: [`#${(30 + i * 20).toString(16)}2020`, `#${(40 + i * 20).toString(16)}3030`] })) };
const cube = (r: number): Array<[number, number, number, number]> => { const o: Array<[number, number, number, number]> = []; for (let z = 0; z < B; z++) for (let y = 0; y < B; y++) for (let x = 0; x < B; x++) o.push([x, y, z, material(r, (x + y + z) % 2)]); return o; };
const set = BlockSet.fromJSON({ format: 'voxpix-set', version: 1, name: 't', size: B, palette: pal, blocks: ids.map((id, i) => ({ id, voxels: cube(i) })) } as unknown as VoxsetFile);
const T = (id: string) => set.index(id);
// 24 capas de bloque (192 de alto) con el terreno por la capa 4-6 y árboles de 5: dos tercios del mundo, aire
const H = 24;
const SPEC: RegionSpec = {
  seed: 7, width: 48, depth: 48, height: H,
  surface: { base: 4, amplitude: 2, scale: 6 },
  strata: [{ material: T('hierba'), depth: 1 }, { material: T('tierra'), depth: 1 }, { material: T('piedra') }],
  scatter: [{ on: [T('hierba')], density: 0.05, spacing: 3, structure: [[0, 0, 1, T('tronco')], [0, 0, 2, T('tronco')], [0, 0, 3, T('tronco')], [0, 0, 4, T('hojas')], [1, 0, 4, T('hojas')], [0, 1, 4, T('hojas')]] }],
};
const TB = 4, TV = TB * B;
const OPTS = { incline: 0.5, sky: true, outline: 'both' as const };
const make = (center: Trozo) => new LiveWindow({ blocks: set, spec: SPEC, nx: 5, ny: 5, chunk: TB, center, margin: 1, bake: OPTS });
const diff = (b: Baked, r: Baked) => {
  let n = 0;
  for (let i = 0; i < r.width * r.height; i++) {
    let d = b.face[i] !== r.face[i] || !(b.pick[i] === r.pick[i] || (Number.isNaN(b.pick[i]!) && Number.isNaN(r.pick[i]!))) || b.sky![i] !== r.sky![i];
    for (let c = 0; c < 4 && !d; c++) d = b.rgba[i * 4 + c] !== r.rgba[i * 4 + c];
    if (d) n++;
  }
  return n;
};

describe('mundo alto: el aire de encima no se rehornea', () => {
  it('andando al este y al norte: las cajas llegan a lo más alto que hay, no a zMax, y queda como hecha de nuevo', () => {
    const win = make([0, 0]);
    const budget = new FrameBudget(1e6);
    const settle = () => { for (let k = 0; k < 2000 && (win.busy || budget.pending); k++) budget.run(); };
    win.update(0, 0, budget); settle();
    const st = win.store as StaticVoxels;
    expect(st.zMax).toBe(H * B - 1);
    const watch = win.state.watchChanges();
    let x = TV / 2, y = TV / 2, boxes = 0, segs = 0;
    for (let s = 0; s < 6 * 8; s++) {
      if (s < 24) x += TV / 8; else y += TV / 8;
      const v0 = (st as unknown as { clock: number }).clock;
      win.update(x, y, budget); budget.run(); win.update(x, y, budget); settle(); win.update(x, y, budget); settle();
      // Las cajas de lo cambiado de cada trozo (las que lee el rehorneado: también las de correr la ventana)
      for (const c of st.changedSince(v0)) {
        const bx = st.changedBox(c, v0);
        if (!bx) continue;
        segs++;
        expect(bx.z1, `trozo ${c}: su caja hasta lo más alto que hay`).toBeLessThanOrEqual(st.contentTop());
      }
      for (const bx of watch.take().boxes) {
        boxes++;
        expect(bx.z1, 'una caja hasta lo más alto que hay').toBeLessThanOrEqual(st.contentTop());
      }
    }
    expect(boxes).toBeGreaterThan(0);
    expect(segs).toBeGreaterThan(0);
    // Lo más alto que hay (el terreno y los árboles) queda muy por debajo de zMax: el aire es la mayor parte del alto
    expect(st.contentTop()).toBeLessThan(st.zMax / 2);
    expect(win.tx0).toBeGreaterThan(-2);
    expect(diff(win.baked, make([win.tx0 + 2, win.ty0 + 2]).baked)).toBe(0);
  });

  it('la capa de sección empieza en lo más alto que hay, no en zMax: en un mundo alto no recorre el aire', () => {
    // 64 x 64 con roca hasta z 23 y una sala dentro; el mundo, de 192 de alto
    const s = new StaticVoxels(pal, 64, 64, 0, 191);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) for (let z = 0; z < 24; z++) {
      if (x >= 20 && x < 44 && y >= 20 && y < 44 && z >= 4 && z < 16) continue;
      s.set(x, y, z, material(0, 1));
    }
    expect(s.contentTop()).toBe(23);
    const view = new WorldView(new WorldState(s, [], null), 0);
    const b = bakeWorld(view.bakeable(), { topZ: s.zMax + 1, incline: 0.5, outline: 'both', sky: true });
    const cut = sectionAround(view.camera, 32, 32, 4, 24);
    const [fy0] = sectionRows(b, cut), [full] = sectionRows(b, cut, s.zMax);
    expect(fy0 - full).toBe(s.zMax - s.contentTop());           // las filas del aire de encima, fuera
    const L = sectionLayer(b, cut)!;
    expect(L.count).toBeGreaterThan(0);
    expect(L.y).toBeGreaterThanOrEqual(fy0 - 1);
  });
});

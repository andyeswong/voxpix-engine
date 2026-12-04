// Un mundo alto con mucho aire encima: la ventana viva anda y las cajas de lo cambiado de los trozos que carga, que
// entran o que bordean llegan hasta lo más alto que hay (StaticVoxels.contentTop), no hasta zMax, así que el aire de
// encima no se rehornea; y lo horneado sigue siendo lo mismo que una ventana hecha de nuevo en ese sitio
import { describe, it, expect } from 'vitest';
import { material, type Palette } from '../src/core';
import { generateRegion, regionTop, type RegionSpec } from '../src/world/regiongen';
import { BlockSet, type VoxsetFile } from '../src/world/blocks';
import { FrameBudget } from '../src/view/budget';
import { LiveWindow, type Trozo } from '../src/world/live';
import type { Baked } from '../src/world/bake';
import { StaticVoxels } from '../src/world/state';
import { bakeWorld } from '../src/world/bake';
import { sectionAround, sectionLayer, sectionRows } from '../src/world/section';
import { WorldState } from '../src/world/state';
import { WorldView } from '../src/world/view';
import { buildSampleRecipe } from '../src/samples/recipes';
import { snapshotWorld } from '../src/world/recipe';
import { bakedFits } from '../src/view/gpu/compositor';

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

  it('regionTop acota lo que genera un mapa: por encima, solo aire', () => {
    const wet: RegionSpec = { ...SPEC, seed: 11, seaLevel: 5, water: T('piedra'), surface: { base: 4, amplitude: 3, scale: 5 } };
    for (const spec of [SPEC, wet]) {
      const top = regionTop(spec);
      let max = -1;
      for (let ry = -2; ry < 2; ry++) for (let rx = -2; rx < 2; rx++) {
        const r = generateRegion(spec, { x0: rx * 8, y0: ry * 8, z0: 0, width: 8, depth: 8, height: spec.height });
        const { width: w, depth: d, height: h } = r.region;
        for (let z = 0; z < h; z++) for (let i = 0; i < w * d; i++) if (r.cells[z * w * d + i]) max = Math.max(max, z);
      }
      expect(max).toBeLessThanOrEqual(top);
      expect(top).toBeLessThan(spec.height - 1);                // y queda muy por debajo del tope del mundo
    }
  });

  it('con bake.topZ desde regionTop, la imagen es la de zMax sin las filas de aire de arriba, también andando', () => {
    const topZ = (regionTop(SPEC) + 1 + 2) * B;
    const small = (center: Trozo) => new LiveWindow({ blocks: set, spec: SPEC, nx: 5, ny: 5, chunk: TB, center, margin: 1, bake: { ...OPTS, topZ } });
    const same = (a: Baked, b: Baked) => {
      // a: la de topZ; b: la de zMax. Las mismas columnas; las filas de a son las de b corridas lo que baja el origen
      const dy = b.options.originY - a.options.originY;
      expect(dy).toBe(H * B - topZ);
      expect(a.height).toBe(b.height - dy);
      let n = 0;
      for (let y = 0; y < a.height; y++) for (let x = 0; x < a.width; x++) {
        const i = y * a.width + x, j = (y + dy) * b.width + x;
        let d = a.face[i] !== b.face[j] || !(a.pick[i] === b.pick[j] || (Number.isNaN(a.pick[i]!) && Number.isNaN(b.pick[j]!))) || a.sky![i] !== b.sky![j];
        for (let c = 0; c < 4 && !d; c++) d = a.rgba[i * 4 + c] !== b.rgba[j * 4 + c];
        if (d) n++;
      }
      // y por encima, en la de zMax, nada
      for (let j = 0; j < dy * b.width; j++) if (b.rgba[j * 4 + 3] || b.pick[j] === b.pick[j]) n++;
      return n;
    };
    expect(same(small([0, 0]).baked, make([0, 0]).baked)).toBe(0);
    const win = small([0, 0]);
    const budget = new FrameBudget(1e6);
    const settle = () => { for (let k = 0; k < 2000 && (win.busy || budget.pending); k++) budget.run(); };
    win.update(0, 0, budget); settle();
    let x = TV / 2, y = TV / 2;
    for (let s = 0; s < 4 * 8; s++) {
      if (s < 16) x += TV / 8; else y += TV / 8;
      win.update(x, y, budget); budget.run(); win.update(x, y, budget); settle(); win.update(x, y, budget); settle();
    }
    expect(diff(win.baked, small([win.tx0 + 2, win.ty0 + 2]).baked)).toBe(0);
    expect(same(win.baked, make([win.tx0 + 2, win.ty0 + 2]).baked)).toBe(0);
  });

  it('la foto de una receta crece con lo más alto que hay (antes, topZ 40 fijo, recortaba un mundo más alto)', () => {
    const b = buildSampleRecipe({ theme: 'medieval', seed: 7 });
    const m = b.world.model, H0 = snapshotWorld(b, { whole: true }).height;
    expect(m.contentTop()).toBeLessThan(38);                       // la de siempre: la misma foto
    const z1 = Math.min(m.zMax, 47);
    for (let z = 0; z <= z1; z++) m.set(2, 2, z, material(0, 1));
    expect(snapshotWorld(b, { whole: true }).height).toBe(H0 + (z1 + 2 - 40));
  });

  it('una imagen horneada que no cabe en una textura de la GPU se ve antes de subirla (y se pinta en la CPU)', () => {
    expect(bakedFits({ width: 1666, height: 2048 }, 2048)).toBe(true);
    expect(bakedFits({ width: 1666, height: 2049 }, 2048)).toBe(false);
    expect(bakedFits({ width: 4097, height: 100 }, 4096)).toBe(false);
  });

  it('memoryStats: el aire y la roca maciza no ocupan datos; lo mezclado, 1 byte por vóxel', () => {
    const s = new StaticVoxels(pal, 32, 32, 0, 191);
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) for (let z = 0; z < 32; z++) s.set(x, y, z, material(0, 1));   // roca maciza
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) s.set(x, y, 32, material((x + y) % 2, 1));                        // una capa de dos valores
    const m = s.memoryStats();
    expect(m.slabs).toBe(4 * 12);
    expect([m.uniform, m.u8, m.u16, m.empty]).toEqual([4 * 2, 4, 0, 4 * 12 - 4 * 3]);
    expect(m.bytes).toBe(4 * (4096 + 512));
  });
});

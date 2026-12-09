// El hueco del velo de carga y la caja de la sección (veil.ts, frame2d.ts: veilLifted; section.ts: missingBox).
// - Una entidad con overVeil se ve por su hueco aunque algo del escenario la tape: el hueco enseña la entidad, no lo que
//   tiene delante (bajo tierra, con la caja de la sección sin pintar, el hueco enseñaba la hierba de encima con la silueta
//   del personaje). Donde el velo no tapa, el cuadro de siempre.
// - El velo no abre la caja de la sección mientras le falten franjas (Veil.step con hold = SectionPainter.missingBox()).
// La GPU, igual: en el oráculo, "velo de carga con el jugador enterrado".
import { describe, it, expect } from 'vitest';
import { material, Model } from '../src/core';
import { StaticVoxels, WorldState } from '../src/world/state';
import { WorldView } from '../src/world/view';
import { bakeWorld } from '../src/world/bake';
import { frame2D, entitySprite, EW, EH, type Frame2DOptions } from '../src/world/frame2d';
import { sectionAround, sectionLayer, SectionPainter } from '../src/world/section';
import { Veil, markVeilAll, veilMask, VEIL_MISSING, VEIL_READY, VEIL_TILE, type VeilFrame } from '../src/world/veil';

const pal = { ramps: [
  { name: 'piedra', colors: ['#202428', '#3a4048', '#565e68', '#76808c', '#9aa4b0'] },
  { name: 'tierra', colors: ['#2a1a10', '#4a3020', '#6a4a30', '#8a6644', '#aa8460'] },
  { name: 'hierba', colors: ['#10301a', '#1e5028', '#2e7038', '#46904c', '#68b060'] },
  { name: 'ropa', colors: ['#601010', '#902020', '#c03030', '#e05050', '#ff8080'] },
] };
const W = 96, D = 96, ZT = 48, TZ0 = 8, TZ1 = 19;
// Un terreno macizo (z < 30) con un túnel este-oeste (y 44..55, z 8..19)
function world(): WorldState {
  const s = new StaticVoxels(pal, W, D, 0, ZT - 1);
  for (let y = 0; y < D; y++) for (let x = 0; x < W; x++) for (let z = 0; z < 30; z++) {
    if (z >= TZ0 && z <= TZ1 && y >= 44 && y <= 55) continue;
    s.set(x, y, z, z === 29 ? material(2, 2 + ((x + y) & 1)) : z >= 24 ? material(1, 2) : material(0, 1 + ((x + y + z) % 3)));
  }
  return new WorldState(s, [], null);
}
// Un personaje de 3 x 3 x 6 de ropa roja, en el túnel (bajo tierra), con overVeil o no
function scene(over: boolean) {
  const st = world();
  const body = new Model(pal, 'cuerpo');
  for (let z = 0; z < 6; z++) for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) body.set(x, y, z, material(3, 2 + (z & 1)));
  const id = st.entities.add({ model: body, x: 48, y: 50, z: TZ0 });
  st.entities.find((e) => e.id === id)!.overVeil = over;
  const view = new WorldView(st, 0);
  const b = bakeWorld(view.bakeable(), { topZ: ZT, incline: 0.5, outline: 'both' });
  return { st, id, view, b };
}
const pxEq = (a: Uint8ClampedArray, b: Uint8ClampedArray, k: number) => a[k] === b[k] && a[k + 1] === b[k + 1] && a[k + 2] === b[k + 2] && a[k + 3] === b[k + 3];

describe('el hueco del velo enseña la entidad', () => {
  it('bajo tierra: sin velo no se ve; con el velo tapando, su hueco la enseña entera (sin luces: el color de su sprite)', () => {
    const { st, id, view, b } = scene(true);
    for (const lights of [false, true]) {
      const o: Frame2DOptions = { vx: 0, vy: 0, vw: b.width, vh: b.height, time: 0, lights, ambient: [0.6, 0.6, 0.6] };
      const plain = frame2D(view.frame(), b, o);
      // Enterrada: el cuadro sin ella es el mismo
      const e = st.entities.find((x) => x.id === id)!;
      const away = { ...view.frame(), entities: view.frame().entities.filter((x) => x.id !== id) };
      expect(Buffer.from(frame2D(away as never, b, o))).toEqual(Buffer.from(plain));
      // Todo tapado
      markVeilAll(b, VEIL_MISSING);
      const v = new Veil(4); v.step(b);
      const f: VeilFrame = { veil: v, color: [10, 200, 30] };
      const holed = frame2D(view.frame(), b, { ...o, veil: f });
      e.overVeil = false;
      const covered = frame2D(view.frame(), b, { ...o, veil: f });
      e.overVeil = true;
      // Los píxeles de su sprite: sin luces, exactamente su color; con luces, ninguno es el de antes (la hierba de encima)
      const d = entitySprite(b, view.frame().entities.find((x) => x.id === id)!, o);
      let n = 0, same = 0;
      for (let j = 0; j < EH; j++) for (let i = 0; i < EW; i++) {
        const s = j * EW + i;
        if (!d.img.rgba[s * 4 + 3]) continue;
        const x = i + d.offX - o.vx, y = j + d.offY - o.vy;
        if (x < 0 || y < 0 || x >= o.vw || y >= o.vh) continue;
        const k = (y * o.vw + x) * 4;
        n++;
        if (!lights) expect([holed[k], holed[k + 1], holed[k + 2], holed[k + 3]]).toEqual([d.img.rgba[s * 4], d.img.rgba[s * 4 + 1], d.img.rgba[s * 4 + 2], 255]);
        if (pxEq(holed, plain, k)) same++;
        // Fuera del velo no hay nada: tapado, el color del velo
        expect([covered[k], covered[k + 1], covered[k + 2]]).toEqual([10, 200, 30]);
      }
      expect(n).toBeGreaterThan(20);
      expect(same).toBe(0);
      // Lo demás del cuadro, igual que sin el hueco
      for (let k = 0; k < holed.length; k += 4) {
        const x = (k / 4) % o.vw, y = Math.floor(k / 4 / o.vw), i = x - d.offX + o.vx, j = y - d.offY + o.vy;
        const inSprite = i >= 0 && j >= 0 && i < EW && j < EH && d.img.rgba[(j * EW + i) * 4 + 3];
        if (!inSprite) expect(pxEq(holed, covered, k)).toBe(true);
      }
      // Con el velo abierto: el cuadro de siempre (enterrada, no se ve)
      markVeilAll(b, VEIL_READY);
      const v0 = new Veil(4); v0.step(b);
      expect(Buffer.from(frame2D(view.frame(), b, { ...o, veil: { veil: v0, color: [10, 200, 30] } }))).toEqual(Buffer.from(plain));
      // Con velo en otra parte (una baldosa de la esquina) y abierto sobre ella: donde no tapa, tampoco se ve
      v0.amount[0] = 255; v0.any = true;
      const corner = frame2D(view.frame(), b, { ...o, veil: { veil: v0, color: [10, 200, 30] } });
      for (let k = 0; k < corner.length; k += 4) {
        const x = (k / 4) % o.vw, y = Math.floor(k / 4 / o.vw);
        if (x >= 2 * VEIL_TILE || y >= 2 * VEIL_TILE) expect(pxEq(corner, plain, k)).toBe(true);
      }
    }
  });

  it('sin overVeil, tapada entera; y una que se ve igual con hueco o sin velo', () => {
    const { view, b } = scene(false);
    const o: Frame2DOptions = { vx: 0, vy: 0, vw: b.width, vh: b.height, time: 0, lights: true, ambient: [0.6, 0.6, 0.6] };
    markVeilAll(b, VEIL_MISSING);
    const v = new Veil(4); v.step(b);
    const out = frame2D(view.frame(), b, { ...o, veil: { veil: v, color: [10, 200, 30] } });
    for (let k = 0; k < out.length; k += 4) expect([out[k], out[k + 1], out[k + 2]]).toEqual([10, 200, 30]);
    // En la superficie (a la vista): por su hueco, lo mismo que sin velo
    const st = world();
    const body = new Model(pal, 'cuerpo');
    for (let z = 0; z < 6; z++) for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) body.set(x, y, z, material(3, 3));
    const id = st.entities.add({ model: body, x: 40, y: 30, z: 30 });
    st.entities.find((e) => e.id === id)!.overVeil = true;
    const vw = new WorldView(st, 0), b2 = bakeWorld(vw.bakeable(), { topZ: ZT, incline: 0.5, outline: 'both' });
    const o2 = { ...o, vw: b2.width, vh: b2.height };
    const seen = frame2D(vw.frame(), b2, o2);
    markVeilAll(b2, VEIL_MISSING);
    const v2 = new Veil(4); v2.step(b2);
    const holed = frame2D(vw.frame(), b2, { ...o2, veil: { veil: v2, color: [10, 200, 30] } });
    let shown = 0;
    for (let k = 0; k < holed.length; k += 4) if (!(holed[k] === 10 && holed[k + 1] === 200 && holed[k + 2] === 30)) { shown++; expect(pxEq(holed, seen, k)).toBe(true); }
    expect(shown).toBeGreaterThan(20);
  });
});

describe('el velo no abre la caja de la sección a medias', () => {
  it('missingBox: con franjas sin pintar, el recuadro de la caja en la imagen (cubre su capa); pintadas, null', () => {
    const { view, b } = scene(false);
    const p = new SectionPainter(b, { ahead: 0, behind: 0 });
    expect(p.missingBox()).toBe(null);
    const cut = sectionAround(view.camera, 48, 50, TZ0, 32);
    p.set(cut, 0);
    const box = p.missingBox()!;
    expect(box).not.toBe(null);
    const L = sectionLayer(b, cut)!;
    expect(box.x0).toBeLessThanOrEqual(L.x); expect(box.y0).toBeLessThanOrEqual(L.y);
    expect(box.x1).toBeGreaterThanOrEqual(L.x + L.w - 1); expect(box.y1).toBeGreaterThanOrEqual(L.y + L.h - 1);
    p.paintAll();
    expect(p.missingBox()).toBe(null);
    p.set(null);
    expect(p.missingBox()).toBe(null);
  });

  it('Veil.step con hold: lo tapado dentro se queda tapado y lo demás abre; sin hold, abre; lo abierto no se cierra', () => {
    const { b } = scene(false);
    markVeilAll(b, VEIL_MISSING);
    const v = new Veil(4); v.step(b);
    expect(v.amount.every((a) => a === 255)).toBe(true);
    markVeilAll(b, VEIL_READY);
    const hold = { x0: 2 * VEIL_TILE + 3, y0: VEIL_TILE, x1: 3 * VEIL_TILE + 1, y1: 2 * VEIL_TILE - 1 };
    const inHold = (i: number) => { const ti = i % v.cols, tj = Math.floor(i / v.cols); return ti >= 2 && ti <= 3 && tj === 1; };
    v.step(b, hold); v.step(b, hold);
    for (let i = 0; i < v.amount.length; i++) expect([i, v.amount[i]]).toEqual([i, inHold(i) ? 255 : 127]);
    for (let k = 0; k < 4; k++) v.step(b, hold);
    for (let i = 0; i < v.amount.length; i++) expect([i, v.amount[i]]).toEqual([i, inHold(i) ? 255 : 0]);
    // Sin hold: abre en openFrames
    const seen: number[] = [];
    const at = 1 * v.cols + 2;
    for (let k = 0; k < 5; k++) { v.step(b); seen.push(v.amount[at]!); }
    expect(seen).toEqual([191, 127, 63, 0, 0]);
    // Lo abierto no se cierra por estar en hold
    v.step(b, hold);
    expect(v.amount[at]).toBe(0);
    expect(veilMask(b).any).toBe(false);
  });

  it('Veil.step con hold en una imagen nueva (un giro): la caja, tapada aunque lo de debajo esté pintado; luego, como siempre', () => {
    const { b } = scene(false);
    markVeilAll(b, VEIL_READY);
    expect(veilMask(b).any).toBe(false);
    const hold = { x0: 2 * VEIL_TILE + 3, y0: VEIL_TILE, x1: 3 * VEIL_TILE + 1, y1: 2 * VEIL_TILE - 1 };
    const v = new Veil(4);
    v.step(b, hold);
    const inHold = (i: number) => { const ti = i % v.cols, tj = Math.floor(i / v.cols); return ti >= 2 && ti <= 3 && tj === 1; };
    for (let i = 0; i < v.amount.length; i++) expect([i, v.amount[i]]).toEqual([i, inHold(i) ? 255 : 0]);
    expect(v.any).toBe(true);
    // Mientras falten franjas, tapada; con la caja pintada (sin hold), abre en openFrames
    v.step(b, hold);
    expect(v.amount[1 * v.cols + 2]).toBe(255);
    const seen: number[] = [];
    for (let k = 0; k < 5; k++) { v.step(b); seen.push(v.amount[1 * v.cols + 2]!); }
    expect(seen).toEqual([191, 127, 63, 0, 0]);
    // Sin hold, una imagen nueva sin nada que tapar no tapa nada
    const v2 = new Veil(4);
    v2.step(b);
    expect(v2.any).toBe(false);
  });
});

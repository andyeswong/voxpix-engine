// La paleta del mundo con los modelos de las entidades (ModelRegistry): cada rampa de un modelo va a la del mundo que
// sea igual en todo, o al final si no hay ninguna. Los cuadros de una animación (cada uno con su paleta), copias de
// una paleta o el mismo personaje con un objeto en la mano no repiten rampas: la paleta del mundo no crece sin fin
// (antes crecía una vez por cada paleta distinta, aunque fuera igual a otra, y en una partida pasaba de MAX_RAMPS).
// Una rampa con el mismo nombre y colores pero emisiva es otra. El valor de cada vóxel de la entidad sigue apuntando a
// una rampa igual a la suya
import { describe, it, expect } from 'vitest';
import { Model, material, decode, clipsFromFile, MAX_RAMPS, type Palette, type ModelFileV2 } from '../src/core';
import { StaticVoxels, WorldState } from '../src/world/state';

const WORLD: Palette = { ramps: [
  { name: 'piedra', colors: ['#202428', '#3a4048', '#565e68'] },
  { name: 'hierba', colors: ['#10301a', '#2e7038', '#68b060'] },
] };
const BODY = () => [
  { name: 'piel', colors: ['#7a4a34', '#a8684a', '#d08e68'] },
  { name: 'camisa', colors: ['#1e3a5a', '#2c5482', '#3f70a8'] },
];
function world(): WorldState { return new WorldState(new StaticVoxels(WORLD, 16, 16, 0, 15), [], null); }
function body(pal: Palette, name = 'cuerpo'): Model {
  const m = new Model(pal, name);
  m.set(0, 0, 0, material(0, 1)); m.set(0, 0, 1, material(1, 2));
  return m;
}
// Cada vóxel de la entidad, en la paleta del mundo, apunta a una rampa igual que la suya (nombre y colores) y al mismo tono
function remapsRight(w: WorldState, id: string): void {
  const e = w.entity(id)!;
  for (const [, , , v] of e.model.entries()) {
    const own = e.model.palette.ramps[decode(v).ramp]!, wv = WorldState.remap(e, v), got = w.palette.ramps[decode(wv).ramp]!;
    expect([got.name, got.colors, !!got.emissive, decode(wv).tone]).toEqual([own.name, own.colors, !!own.emissive, decode(v).tone]);
  }
}

describe('la paleta del mundo con los modelos', () => {
  it('dos paletas iguales en contenido (objetos distintos) añaden sus rampas una sola vez', () => {
    const w = world();
    w.entities.add({ id: 'a', model: body({ ramps: BODY() }), x: 1, y: 1, z: 0 });
    const n = w.palette.ramps.length;
    expect(n).toBe(2 + 2);
    for (let k = 0; k < 20; k++) w.entities.add({ id: `b${k}`, model: body({ ramps: BODY() }), x: 2, y: 2, z: 0 });
    expect(w.palette.ramps.length).toBe(n);
    remapsRight(w, 'a'); remapsRight(w, 'b7');
  });

  it('los cuadros de un clip (cada uno con su paleta al leer el fichero) no repiten rampas', () => {
    const w = world();
    const frame = (dz: number) => ({ ms: 100, voxels: [[0, 0, dz, material(0, 1)], [0, 0, dz + 1, material(1, 1)]] as Array<[number, number, number, number]> });
    const file: ModelFileV2 = { format: 'voxpix', version: 2, name: 'andar', palette: { ramps: BODY() }, voxels: frame(0).voxels, animation: { frames: [frame(0), frame(1), frame(2), frame(3)] } } as unknown as ModelFileV2;
    const frames = clipsFromFile(file)[0]!.frames;
    for (const f of frames) w.models.register(f.model);
    expect(w.palette.ramps.length).toBe(2 + 2);
  });

  it('con un objeto en la mano: solo se añaden las rampas del objeto; las del cuerpo van a las mismas', () => {
    const w = world();
    w.entities.add({ id: 'solo', model: body({ ramps: BODY() }), x: 1, y: 1, z: 0 });
    const n = w.palette.ramps.length;
    for (const item of ['hierro', 'oro', 'madera']) {
      const m = body({ ramps: [...BODY(), { name: item, colors: ['#303030', '#808080'] }] }, `con-${item}`);
      m.set(1, 0, 1, material(2, 1));
      w.entities.add({ id: item, model: m, x: 3, y: 3, z: 0 });
      remapsRight(w, item);
    }
    expect(w.palette.ramps.length).toBe(n + 3);
    // Las rampas del cuerpo, en el mismo sitio para todos
    expect(WorldState.remap(w.entity('oro')!, material(0, 1))).toBe(WorldState.remap(w.entity('solo')!, material(0, 1)));
  });

  it('una rampa con el mismo nombre y colores pero emisiva (o de otro material) es otra rampa', () => {
    const w = world();
    w.entities.add({ id: 'normal', model: body({ ramps: BODY() }), x: 1, y: 1, z: 0 });
    const n = w.palette.ramps.length;
    w.entities.add({ id: 'destello', model: body({ ramps: BODY().map((r) => ({ ...r, emissive: true })) }), x: 2, y: 2, z: 0 });
    expect(w.palette.ramps.length).toBe(n + 2);
    remapsRight(w, 'destello');
    w.entities.add({ id: 'vidrio', model: body({ ramps: BODY().map((r) => ({ ...r, material: 'vidrio' })) }), x: 3, y: 3, z: 0 });
    expect(w.palette.ramps.length).toBe(n + 4);
  });

  it('un modelo con rampas iguales a las del mundo las usa; worldPalette sigue siendo solo la del mundo', () => {
    const w = world();
    const m = new Model({ ramps: [{ ...WORLD.ramps[1]! }, ...BODY()] }, 'mixto');
    m.set(0, 0, 0, material(0, 1)); m.set(0, 0, 1, material(2, 1));
    w.entities.add({ id: 'm', model: m, x: 1, y: 1, z: 0 });
    expect(w.palette.ramps.map((r) => r.name)).toEqual(['piedra', 'hierba', 'piel', 'camisa']);
    remapsRight(w, 'm');
    expect(w.models.worldPalette().ramps.map((r) => r.name)).toEqual(['piedra', 'hierba']);
  });

  it('las rampas de las entidades no gastan huecos de la paleta de los vóxeles del mundo (la de los materiales)', () => {
    // Un mundo de 43 rampas y entidades con 28 propias: juntas pasarían de MAX_RAMPS
    const world: Palette = { ramps: Array.from({ length: 43 }, (_, i) => ({ name: `m${i}`, colors: ['#101010', `#${(20 + i).toString(16).padStart(2, '0')}4040`] })) };
    const w = new WorldState(new StaticVoxels(world, 16, 16, 0, 15), [], null);
    const solid = w.solid.palette;
    for (let k = 0; k < 7; k++) {
      const pal: Palette = { ramps: Array.from({ length: 4 }, (_, i) => ({ name: `e${k}-${i}`, colors: ['#202020', `#${(40 + k * 4 + i).toString(16).padStart(2, '0')}8080`] })) };
      const m = new Model(pal, `ent${k}`);
      for (let i = 0; i < 4; i++) m.set(0, 0, i, material(i, 1));
      w.entities.add({ id: `e${k}`, model: m, x: 2, y: 2, z: 0 });
      remapsRight(w, `e${k}`);
    }
    expect(w.palette.ramps.length).toBe(43 + 28);
    expect(w.solid.palette).toBe(solid);                            // la de los vóxeles, la misma
    expect(w.solid.palette.ramps.length).toBeLessThanOrEqual(MAX_RAMPS);
  });
});

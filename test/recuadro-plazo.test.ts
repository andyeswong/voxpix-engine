// Un recuadro grande del rehorneado con un plazo pequeño termina en un número acotado de llamadas, aunque lo que lee
// cambie en cada cuadro (una copia girada que se pone al día, un vecino escrito): preparar lo expuesto de una franja
// puede quedarse sin plazo una vez; a la siguiente, la franja se pinta igual (renderColumns hace lo que falte). Antes,
// con su preparación perdida en cada llamada, no pasaba nunca de su primera franja: tras un giro la cola se quedaba con
// él en cabeza, gastando su plazo en cada cuadro, y el velo de carga sin abrirse. Y lo pintado es lo mismo que sin plazo
import { describe, it, expect } from 'vitest';
import { material, type Palette } from '../src/core';
import { StaticVoxels, WorldState } from '../src/world/state';
import { WorldView } from '../src/world/view';
import { bakeWorld, rebakeJobs, type Baked } from '../src/world/bake';

const pal: Palette = { ramps: [{ name: 'p', colors: ['#202020', '#606060', '#a0a0a0'] }, { name: 'h', colors: ['#103010', '#307030', '#50a050'] }] };
const W = 384, D = 384;
function world(): { st: StaticVoxels; b: Baked } {
  const st = new StaticVoxels(pal, W, D, 0, 95);
  for (let y = 0; y < D; y++) for (let x = 0; x < W; x++) {
    const h = 40 + ((x * 7 + y * 3) % 9);
    for (let z = 0; z < h; z++) st.set(x, y, z, material(z === h - 1 ? 1 : 0, (x + y + z) % 3));
  }
  return { st, b: bakeWorld(new WorldView(new WorldState(st, [], null), 0).bakeable(), { topZ: 96, incline: 0.5, outline: 'both', sky: true }) };
}
const all = (st: StaticVoxels) => Array.from({ length: st.cols * st.rows }, (_, c) => c);

describe('un recuadro grande bajo plazo', () => {
  it('termina aunque lo que lee su primera franja cambie en cada llamada, y pinta lo mismo que sin plazo', () => {
    const { st, b } = world();
    const [rect] = rebakeJobs(b, all(st), [], undefined, { band: 16, rows: 64, merge: true });
    expect(rect!.key.startsWith('rect:')).toBe(true);
    let calls = 0;
    for (; calls < 5000; calls++) {
      if (rect!.run(performance.now() + 1)) break;
      for (let cy = 0; cy < st.rows; cy++) st.touch(cy * st.cols);     // lo que lee la primera franja, cambiado
    }
    expect(calls).toBeLessThan(5000);
    // La misma imagen que rehorneando todo sin plazo
    const ref = world();
    for (const j of rebakeJobs(ref.b, all(ref.st), [], undefined, { band: 16, rows: 64, merge: true }).slice(0, 1)) while (!j.run(Infinity));
    let differ = 0;
    for (let i = 0; i < b.rgba.length; i++) if (b.rgba[i] !== ref.b.rgba[i]) differ++;
    expect(differ).toBe(0);
  });
});

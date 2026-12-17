// Original scene for this project (not derived from any other work).
// Gallery of the c05 carving builder (kit/c05-buddha.ts): a seated Buddha with attendants in a niche, the camera
// swinging from -40 to +40 degrees off-axis over the loop, day for the first half, lamp-lit night after.
// Render with: node --import tsx tools/places_still.mts tools/places_china-yungang-grottoes_gallery.mts 5,25,50,75 190 106 /tmp/g.png
import type { Grid, SceneDef, SceneInstance, SceneOptions } from '../src/scenes/scene.ts';
import { Canvas, RAMP } from '../src/scenes/places/kit/canvas.ts';
import { Camera } from '../src/scenes/places/kit/camera.ts';
import { MOODS, Timeline } from '../src/scenes/places/kit/tod.ts';
import { Sky } from '../src/scenes/places/kit/sky.ts';
import { Lights, Mesh, mat } from '../src/scenes/places/kit/mesh.ts';
import { Carving, seatedBuddha, standingFigure, apsara, nicheTex } from '../src/scenes/places/kit/c05-buddha.ts';
import { lantern } from '../src/scenes/places/kit/cast.ts';
import { loopTime } from '../src/scenes/places/kit/core.ts';

const L = 100;
const PAINT = { near: 0.55, far: 0.45, rays: 0.04, nearRadius: 0.73, farRadius: 3, rayLength: 6 };
class G implements SceneInstance {
  loopSeconds = L; paint = PAINT;
  cv = new Canvas(PAINT); cam: Camera;
  tod = new Timeline([{ at: 0, mood: MOODS.golden }, { at: 0.45, mood: MOODS.golden }, { at: 0.5, mood: MOODS.night }, { at: 0.95, mood: MOODS.night }], L, 200, 160, 30, 0.2);
  sky = new Sky(L, {});
  fig = new Carving(); rock = new Mesh(); lights = new Lights(8);
  constructor(o: SceneOptions) {
    this.cam = new Camera(o.cols, o.rows, { vfov: 40, minHFov: 50 });
    const f = this.fig;
    f.mats[0] = { albedo: [0.72, 0.58, 0.42], ramp: RAMP.stone };
    const halo = f.addMat({ albedo: [0.66, 0.5, 0.36], ramp: RAMP.stone });
    seatedBuddha(f, { h: 13.7, y: 0, z: 0.3, shoulders: 0.3, head: 0.12, throne: 0, halo: 0.2, mandorla: 0.62, haloMat: halo });
    standingFigure(f, { h: 9, x: -14, kind: 'bodhisattva', haloMat: halo });
    standingFigure(f, { h: 9, x: 14, kind: 'king' });
    f.place(0, 0, 0, Math.PI);
    const rockM = mat([0.6, 0.47, 0.34], RAMP.stone, { shade: (q) => { nicheTex(q, 1.2, 1.6, 0, 30); } });
    // back wall of the niche (faces -z) at z = 0 and a cliff around
    this.rock.quad([-25, 0, 0.01], [25, 0, 0.01], [25, 24, 0.01], [-25, 24, 0.01], rockM);
    this.rock.quad([-25, 0, -12], [25, 0, -12], [25, 0, 0], [-25, 0, 0], mat([0.4, 0.33, 0.25], RAMP.stone));
    void this.rock;
  }
  render(t: number, g: Grid) {
    const tt = loopTime(t, L), cv = this.cv, cam = this.cam;
    cv.begin(g);
    const s = this.tod.at(tt);
    const a = (-40 + 80 * ((tt / L * 2) % 1)) * Math.PI / 180;
    cam.lookAt(Math.sin(a) * 42, 8, -Math.cos(a) * 42, 0, 9, 0);
    this.lights.clear();
    lantern(cv, cam, s, this.lights, -6, 3, -9, 0.8, s.lights, [1, 0.5, 0.2], 0, 1);
    lantern(cv, cam, s, this.lights, 6, 3, -9, 0.8, s.lights, [1, 0.5, 0.2], 0, 2);
    this.fig.draw(cv, cam, s, tt, L, this.lights);
    this.rock.draw(cv, cam, s, tt, this.lights);
    this.sky.draw(cv, cam, s, tt);
    apsara(cv, cam, tt, L, -10 + 20 * ((tt / L * 4) % 1), 20, -3, 1, 0, 2.5, [0.9, 0.75, 0.6], [0.3, 0.8, 0.75], [0.9, 0.3, 0.2], 0.6);
    cv.outline([0.1, 0.08, 0.06], 1, 1.15, 4);
  }
}
export const scene: SceneDef = { id: 'c05-gallery', name: 'c05 gallery', create: (o) => new G(o) };

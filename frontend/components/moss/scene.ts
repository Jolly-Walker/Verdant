import { Geometry, Mesh, Program, Renderer, Triangle } from 'ogl';
import { palette } from '@/tailwind.config';
import {
  type Box,
  type canvasFor,
  type Lay,
  MAX_CLEARINGS,
  MAX_PLANTS,
  MAX_TRAILS,
  type Tier,
} from './geometry';
import { growBed, SPACING, settle, sprigMesh, stalkMesh } from './growBed';

/** Fewer, larger sprigs where the device is slower. */
const SPACING_BY_TIER = { full: SPACING, lite: 11 };

const rgb = (hex: string) =>
  [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];

// The shape of the pressed ground. Both the floor and the sprigs read it, so
// the moss always ends where the floor begins.
const LAY = /* glsl */ `
  precision highp float;
  uniform vec2 uSize;
  uniform float uCut;
  uniform float uRough;
  uniform int uClearings;
  uniform vec4 uClearing[${MAX_CLEARINGS}];
  uniform vec2 uKind[${MAX_CLEARINGS}];
  uniform vec3 uDome[${MAX_CLEARINGS}];
  uniform int uPlants;
  uniform vec4 uPlant[${MAX_PLANTS}];
  uniform float uPlantRound[${MAX_PLANTS}];
  uniform int uTrails;
  uniform vec4 uTrail[${MAX_TRAILS}];
  uniform vec2 uTrod[${MAX_TRAILS}];
  uniform vec4 uTread[${MAX_TRAILS}];
  uniform vec4 uMeter;
  uniform float uMeterTo;

  float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * .1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3. - 2. * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x),
               mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float box(vec2 p, vec4 b, float r) {
    vec2 h = b.zw * .5;
    vec2 q = abs(p - b.xy - h) - h + r;
    return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r;
  }
  float merge(float a, float b, float k) {
    float h = max(k - abs(a - b), 0.) / k;
    return min(a, b) - h * h * k * .25;
  }
  // Distance to the cleared fern floor, to the hollows and to the trails, negative inside.
  vec3 ground(vec2 p) {
    vec3 d = vec3(1e4);
    for (int i = 0; i < ${MAX_CLEARINGS}; i++) {
      if (i >= uClearings) break;
      float c = box(p, uClearing[i], uKind[i].x);
      if (uDome[i].z > 0.) c = -merge(-c, length(p - uDome[i].xy) - uDome[i].z, 90.);
      if (uKind[i].y > .5) d.y = merge(d.y, c, 46.);
      else d.x = merge(d.x, c, 46.);
    }
    for (int i = 0; i < ${MAX_TRAILS}; i++) {
      if (i >= uTrails) break;
      vec2 a = uTrail[i].xy;
      vec2 along = uTrail[i].zw - a;
      float reach = max(length(along), 1.);
      float at = clamp(dot(p - a, along) / reach, 0., reach);
      float wide = uTrod[i].x + 12. * smoothstep(0., 50., at);
      d.z = min(d.z, length(p - a - along / reach * at) - mix(-34., wide, uTrod[i].y));
    }
    return d;
  }
  // Distance to planted moss, negative inside.
  float planted(vec2 p) {
    float d = 1e4;
    for (int i = 0; i < ${MAX_PLANTS}; i++) {
      if (i >= uPlants) break;
      d = merge(d, box(p, uPlant[i], uPlantRound[i]), 150.);
    }
    // Growth swells and thins along its length, so a strip is a bank and not a hedge.
    return d + (noise(p / 170.) - .5) * 58. * uRough;
  }
  float ragged(vec2 p) {
    return uRough *
      ((noise(p / 118.) - .5) * 40. + (noise(p / 37.) - .5) * 17. + (noise(p / 13.) - .5) * 7.);
  }
  // How bare the ground is: negative where it is open, rising into the moss.
  float open(vec2 p, vec3 d, float moss) {
    float clear = merge(d.x, merge(d.y, d.z, 46.), 34.);
    // On a page longer than the canvas the moss ends before the canvas does.
    clear = merge(clear, uCut - p.y, 60.);
    return merge(clear, -moss, 50.) + ragged(p);
  }
  float open(vec2 p) { return open(p, ground(p), planted(p)); }
`;

const FLOOR_VERTEX = /* glsl */ `
  attribute vec2 position;
  void main() { gl_Position = vec4(position, 1., 1.); }
`;

const FLOOR_FRAGMENT = /* glsl */ `
  ${LAY}
  uniform float uRatio;
  uniform vec3 uFern;
  uniform vec3 uWet;
  void main() {
    vec2 p = gl_FragCoord.xy / uRatio;
    p.y = uSize.y - p.y;
    vec3 near = ground(p);
    float moss = planted(p);
    float d = open(p, near, moss);
    float tread = 1e4;
    for (int i = 0; i < ${MAX_TRAILS}; i++) {
      if (i >= uTrails) break;
      if (uTread[i].z > 0.) tread = min(tread, box(p, uTread[i], 16.) + (1. - uTrod[i].y) * 60.);
    }
    // On open floor the wet ground ends at its own edge; under moss it runs on past it.
    float under = smoothstep(-20., 34., -moss);
    float hollow = near.y + ragged(p) * .35 * (1. - under);
    float wet = merge(tread, merge(hollow, near.z, 46.) - 30. * under, 22.);
    vec3 c = mix(uWet, uFern, smoothstep(-.7, .7, wet));
    c *= 1. + (noise(p / 150.) - .5) * .07;
    // The bank stands above the floor and the light comes from the upper left.
    float shade = smoothstep(-16., 12., open(p - vec2(15., 20.)));
    float close = smoothstep(-26., 4., d);
    vec2 up = p - vec2(9., 13.);
    vec3 above = ground(up);
    float lip = smoothstep(-16., 6., merge(above.y + ragged(up) * .35, above.z, 46.));
    shade = max(shade, lip * step(near.y, 60.) * step(wet, 0.) * step(-6., -near.y - 6.) * .7);
    c *= 1. - .38 * shade - .18 * close;
    c = mix(c, vec3(.045, .150, .085), smoothstep(-2., 10., d));
    // The meter's bed: a shallow trough.
    if (uMeter.z > 1.) {
      float m = box(p, uMeter, uMeter.w * .5);
      float rim = smoothstep(-9., 0., box(p - vec2(2., 5.), uMeter, uMeter.w * .5));
      c = mix(c, uWet * mix(.62, .4, rim), smoothstep(.7, -.7, m));
    }
    gl_FragColor = vec4(c, 1.);
  }
`;

const SPRIG_VERTEX = /* glsl */ `
  ${LAY}
  attribute vec3 position;
  attribute float along;
  attribute vec4 root;
  attribute vec4 lie;
  attribute vec3 vary;
  uniform vec3 uTouch;
  uniform float uGrown;
  uniform float uSprig;
  varying vec3 vColor;

  void main() {
    vec2 p = root.xy;
    vec2 slope = lie.xy;
    float crest = vary.z;
    float bare = open(p);
    float grow = smoothstep(-7., 5., bare);
    grow *= mix(.62, 1., smoothstep(0., 26., bare));
    float ground = root.z;
    float size = root.w * 11.6 * uSprig;

    if (uMeter.z > 1.) {
      vec4 bed = vec4(uMeter.xy + vec2(3., 7.), uMeter.zw - vec2(6., 8.));
      float at = (p.x - uMeter.x) / uMeter.z;
      float inBed = smoothstep(1., -4., box(p, bed, bed.w * .5));
      // Bare at liquidation, thickening with every step away from it.
      float lush = smoothstep(-.02, .36, at);
      float up = inBed * step(at + (noise(p / 9.) - .5) * .05, uMeterTo) * step(vary.x, .3 + lush);
      if (box(p, uMeter, uMeter.w * .5) < 0.) {
        grow = up * mix(.5, 1., lush);
        ground = 3. + 10. * lush * sin(3.14 * clamp((p.y - uMeter.y) / uMeter.w, 0., 1.));
        size *= 1.08;
        slope = vec2(0., (p.y - uMeter.y) / uMeter.w - .5) * .8;
        crest = 1.01;
      }
    }

    grow *= smoothstep(vary.y * .45, vary.y * .45 + .55, uGrown);

    vec2 away = p - uTouch.xy;
    float press = uTouch.z * exp(-dot(away, away) / 3600.);
    float stand = grow * (1. - .9 * press);

    float spin = lie.z;
    vec2 leaf = mat2(cos(spin), sin(spin), -sin(spin), cos(spin)) * position.xy;
    vec3 local = vec3(leaf * (1. + .35 * press), position.z * (1. - .8 * press)) * size * grow;
    // Sprigs lean with the cushion they grow on.
    local.xy += slope * position.z * size * .34 * grow;

    float z = ground * stand + local.z;
    vec2 at = vec2(p.x + local.x, p.y + local.y * .84 - z * .55);
    gl_Position = vec4(at.x / uSize.x * 2. - 1., 1. - at.y / uSize.y * 2.,
      1. - 2. * (z * .84 + (p.y + local.y) * .55 + 90.) / (uSize.y + 320.), 1.);
    if (grow < .03) gl_Position = vec4(2., 2., 2., 1.);

    // Light: the cushion's form first, then which way each leaf faces.
    vec3 n = normalize(vec3(slope * .95, 1.));
    vec3 sun = normalize(vec3(-.58, -.62, .62));
    float form = clamp(dot(n, sun), 0., 1.);
    float face = dot(normalize(vec3(leaf, .7)), sun);
    float light = .06 + form * .84 + face * .22 + (vary.x - .5) * .14;
    if (crest > 1.) light += .16;
    light *= mix(.34, 1., along);
    light *= mix(.46, 1., crest);
    light *= mix(.62, 1., smoothstep(.1, 1., grow));
    light *= 1. - .5 * press;

    vec3 shadow = vec3(.055, .180, .100);
    vec3 mid = mix(vec3(.140, .380, .215), vec3(.250, .440, .150), lie.w);
    vec3 high = mix(vec3(.390, .630, .350), vec3(.590, .720, .330), lie.w);
    vColor = mix(shadow, mid, smoothstep(.02, .48, light));
    vColor = mix(vColor, high, smoothstep(.45, 1.08, light));
  }
`;

const SPRIG_FRAGMENT = /* glsl */ `
  precision highp float;
  varying vec3 vColor;
  void main() { gl_FragColor = vec4(vColor, 1.); }
`;

// Spore stalks. They stand on the moss and go down with it when it is pressed.
const STALK_VERTEX = /* glsl */ `
  ${LAY}
  attribute vec3 position;
  attribute vec4 root;
  attribute vec3 vary;
  uniform vec3 uTouch;
  uniform float uGrown;
  float stands(vec2 p) {
    vec2 away = p - uTouch.xy;
    return smoothstep(8., 26., open(p)) * smoothstep(.6, 1., uGrown)
      * (1. - .8 * uTouch.z * exp(-dot(away, away) / 3600.));
  }
  vec4 place(vec2 at, float depth) {
    return vec4(at.x / uSize.x * 2. - 1., 1. - at.y / uSize.y * 2.,
      1. - 2. * (depth + 90.) / (uSize.y + 320.), 1.);
  }
  varying vec3 vColor;
  void main() {
    vec2 p = root.xy;
    float up = stands(p);
    float tall = (20. + 15. * vary.x) * up;
    float lean = (vary.y - .35) * 15. * up;
    bool capsule = position.z > .5;
    float t = capsule ? 1. : position.y;
    vec2 stem = vec2(lean * t * t, -tall * t);
    vec2 offset = capsule
      ? mat2(.9, .44, -.44, .9) * (position.xy * vec2(1.7, 3.3))
      : vec2(position.x * .55, 0.);
    float z = root.z + tall * t;
    vec2 at = vec2(p.x, p.y - root.z * .55 - 4.) + stem + offset * up;
    gl_Position = place(at, z * .84 + p.y * .55 + 8.);
    if (up < .3) gl_Position = vec4(2., 2., 2., 1.);
    vColor = capsule
      ? mix(vec3(.62, .74, .36), vec3(.90, .94, .66), clamp(.5 - position.x * .4 - position.y * .4, 0., 1.))
      : mix(vec3(.28, .44, .16), vec3(.72, .82, .44), t);
  }
`;

const zeros = (n: number) => new Array<number>(n).fill(0);

/** `values` of each item in one flat array, padded to the shader's `size`. ogl takes only plain arrays. */
function pack<T>(items: readonly T[], size: number, each: number, values: (item: T) => number[]) {
  const out = zeros(size * each);
  items.slice(0, size).forEach((item, i) => {
    out.splice(i * each, each, ...values(item));
  });
  return out;
}

/** The part of a box on the canvas, in whole tiles so that a small move needs no new moss. */
function plotAround([x, y, w, h]: Box, width: number, height: number): Box {
  const TILE = 160;
  const spill = 60;
  const down = (v: number) => Math.floor(v / TILE) * TILE;
  const up = (v: number) => Math.ceil(v / TILE) * TILE;
  const left = down(Math.max(x, 0) - spill);
  const top = down(Math.max(y, 0) - spill);
  return [
    left,
    top,
    up(Math.min(x + w, width) + spill) - left,
    up(Math.min(y + h, height) + spill) - top,
  ];
}

const holds = (a: Box, b: Box) =>
  a[0] <= b[0] && a[1] <= b[1] && a[0] + a[2] >= b[0] + b[2] && a[1] + a[3] >= b[1] + b[3];

/** The moss, drawn only when something about it has changed and only while it can be seen. */
export class MossScene {
  private renderer: Renderer;
  private uniforms: Record<string, { value: unknown }>;
  private floor: Mesh;
  private sprigProgram: Program;
  private stalkProgram: Program;
  private growing: Mesh[] = [];
  private plots: Box[] = [];
  private size = [1, 1];
  private queued = 0;
  private stale = false;
  private seen = true;

  /** Throws when there is no WebGL, or only a software one. */
  constructor(
    canvas: HTMLCanvasElement,
    private tier: Exclude<Tier, 'flat'>,
  ) {
    // The first call for a context decides its attributes; ogl then gets this same one.
    const context = canvas.getContext('webgl2', {
      alpha: false,
      antialias: true,
      powerPreference: 'low-power',
      failIfMajorPerformanceCaveat: true,
    });
    if (!context) throw new Error('No WebGL fast enough for moss');
    this.renderer = new Renderer({ canvas });
    const { gl } = this.renderer;
    this.uniforms = {
      uSize: { value: [1, 1] },
      uCut: { value: 1e4 },
      uRough: { value: 1 },
      uRatio: { value: 1 },
      uFern: { value: rgb(palette.floor.fern) },
      uWet: { value: rgb(palette.floor.wet) },
      uClearings: { value: 0 },
      uClearing: { value: zeros(MAX_CLEARINGS * 4) },
      uKind: { value: zeros(MAX_CLEARINGS * 2) },
      uDome: { value: zeros(MAX_CLEARINGS * 3) },
      uPlants: { value: 0 },
      uPlant: { value: zeros(MAX_PLANTS * 4) },
      uPlantRound: { value: zeros(MAX_PLANTS) },
      uTrails: { value: 0 },
      uTrail: { value: zeros(MAX_TRAILS * 4) },
      uTrod: { value: zeros(MAX_TRAILS * 2) },
      uTread: { value: zeros(MAX_TRAILS * 4) },
      uMeter: { value: [0, 0, 0, 0] },
      uMeterTo: { value: 0 },
      uTouch: { value: [0, 0, 0] },
      uGrown: { value: 0 },
      uSprig: { value: SPACING_BY_TIER[tier] / SPACING },
    };
    this.floor = new Mesh(gl, {
      geometry: new Triangle(gl),
      program: new Program(gl, {
        vertex: FLOOR_VERTEX,
        fragment: FLOOR_FRAGMENT,
        uniforms: this.uniforms,
        depthWrite: false,
        depthTest: false,
      }),
    });
    this.sprigProgram = new Program(gl, {
      vertex: SPRIG_VERTEX,
      fragment: SPRIG_FRAGMENT,
      uniforms: this.uniforms,
      cullFace: false,
    });
    this.stalkProgram = new Program(gl, {
      vertex: STALK_VERTEX,
      fragment: SPRIG_FRAGMENT,
      uniforms: this.uniforms,
      cullFace: false,
    });
  }

  resize({ width, height, dpr, cut, rough }: ReturnType<typeof canvasFor>) {
    this.renderer.dpr = dpr;
    this.renderer.setSize(width, height);
    this.size = [width, height];
    this.uniforms.uSize.value = this.size;
    this.uniforms.uRatio.value = dpr;
    this.uniforms.uRough.value = rough;
    this.uniforms.uCut.value = cut ? height - 70 : 1e4;
    this.queue();
  }

  /** Make sure there is moss to show wherever `lay` wants some. Grown moss is kept. */
  plant({ plants, meter }: Lay) {
    const wanted = [...plants.map((p) => p.box), ...(meter.box[2] > 0 ? [meter.box] : [])];
    const [width, height] = this.size;
    const plots = wanted
      .map((box) => plotAround(box, width, height))
      .filter((plot) => !this.plots.some((have) => holds(have, plot)));
    if (plots.length === 0) return;
    this.plots = [
      ...this.plots.filter((have) => !plots.some((plot) => holds(plot, have))),
      ...plots,
    ];
    this.grow();
  }

  private grow() {
    const { gl } = this.renderer;
    for (const mesh of this.growing) mesh.geometry.remove();
    const bed = growBed(this.plots, SPACING_BY_TIER[this.tier]);
    const sprig = sprigMesh();
    const sprigs = new Mesh(gl, {
      frustumCulled: false,
      program: this.sprigProgram,
      geometry: new Geometry(gl, {
        position: { size: 3, data: sprig.position },
        along: { size: 1, data: sprig.along },
        index: { data: sprig.index },
        root: { instanced: 1, size: 4, data: bed.root },
        lie: { instanced: 1, size: 4, data: bed.lie },
        vary: { instanced: 1, size: 3, data: bed.vary },
      }),
    });
    const stalk = stalkMesh();
    const colony = settle(bed);
    const stalks = new Mesh(gl, {
      frustumCulled: false,
      program: this.stalkProgram,
      geometry: new Geometry(gl, {
        position: { size: 3, data: stalk.position },
        index: { data: stalk.index },
        root: { instanced: 1, size: 4, data: colony.root },
        vary: { instanced: 1, size: 3, data: colony.vary },
      }),
    });
    this.growing = [sprigs, stalks];
    this.queue();
  }

  lay({ plants, clearings, trails, meter }: Lay) {
    const u = this.uniforms;
    u.uClearings.value = Math.min(clearings.length, MAX_CLEARINGS);
    u.uClearing.value = pack(clearings, MAX_CLEARINGS, 4, (c) => [...c.box]);
    u.uKind.value = pack(clearings, MAX_CLEARINGS, 2, (c) => [c.radius, c.wet ? 1 : 0]);
    u.uDome.value = pack(clearings, MAX_CLEARINGS, 3, (c) => [...c.dome]);
    u.uPlants.value = Math.min(plants.length, MAX_PLANTS);
    u.uPlant.value = pack(plants, MAX_PLANTS, 4, (s) => [...s.box]);
    u.uPlantRound.value = pack(plants, MAX_PLANTS, 1, (s) => [s.radius]);
    u.uTrails.value = Math.min(trails.length, MAX_TRAILS);
    u.uTrail.value = pack(trails, MAX_TRAILS, 4, (s) => [...s.a, ...s.b]);
    u.uTrod.value = pack(trails, MAX_TRAILS, 2, (s) => [s.half, s.open]);
    u.uTread.value = pack(trails, MAX_TRAILS, 4, (s) => [...s.tread]);
    u.uMeter.value = [...meter.box];
    u.uMeterTo.value = meter.to;
    this.queue();
  }

  /** 0 bare ground, 1 fully grown. */
  growTo(amount: number) {
    this.uniforms.uGrown.value = amount;
    this.queue();
  }

  /** Press the moss down around a point. */
  touch(x: number, y: number, strength: number) {
    this.uniforms.uTouch.value = [x, y, strength];
    this.queue();
  }

  /** Off screen, changes are kept and drawn once on return. */
  show(seen: boolean) {
    this.seen = seen;
    if (seen && this.stale) this.queue();
  }

  private queue() {
    if (this.queued) return;
    if (!this.seen) {
      this.stale = true;
      return;
    }
    this.queued = requestAnimationFrame(() => {
      this.queued = 0;
      this.stale = false;
      this.renderer.render({ scene: this.floor });
      for (const mesh of this.growing) this.renderer.render({ scene: mesh, clear: false });
    });
  }

  dispose() {
    cancelAnimationFrame(this.queued);
    this.renderer.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

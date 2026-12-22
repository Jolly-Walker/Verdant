import { Geometry, Mesh, Program, Renderer, Triangle } from 'ogl';
import { growBed, settle, sprigMesh, stalkMesh } from './growBed';

export type Box = [x: number, y: number, w: number, h: number];

export interface Trail {
  /** The row the trail leaves from. */
  row: Box;
  /** How far the trail is trodden, 0 to 1. */
  open: number;
}

export interface Lay {
  /** Right edge of the list's open ground. */
  column: number;
  clearing: Box;
  trails: [Trail, Trail];
  /** Bed for the health factor growth. Zero width when there is no debt. */
  meter: Box;
  /** Where the growth stops, 0 to 1 across the meter. */
  meterTo: number;
  /** x, y, strength */
  touch: [number, number, number];
  /** 0 bare ground, 1 fully grown */
  grown: number;
}

/** Ground colours, shared with the CSS so text contrast is one decision. */
export const GROUND = { fern: '#22583c', wet: '#143f2d' };

const rgb = (hex: string) =>
  [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];

// The shape of the pressed ground. Both the floor and the sprigs read it, so
// the moss always ends where the floor begins.
const LAY = /* glsl */ `
  precision highp float;
  uniform vec2 uSize;
  uniform float uColumn;
  uniform vec4 uClearing;
  uniform vec4 uRowA;
  uniform vec4 uRowB;
  uniform vec2 uOpen;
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
  float trail(vec2 p, vec4 row, float open) {
    vec2 a = vec2(uColumn - 22., row.y + row.w * .5);
    vec2 b = vec2(uClearing.x + 50.,
      clamp(a.y, uClearing.y + 70., uClearing.y + uClearing.w - 70.));
    vec2 d = b - a;
    float t = clamp(dot(p - a, d) / dot(d, d), 0., 1.);
    return length(p - a - d * t) - mix(-34., row.w * .5 + 12. * smoothstep(-20., 30., p.x - uColumn), open);
  }
  float deep(vec2 p) {
    float d = box(p, uClearing, 74.);
    // A cushion swells into the empty lower right corner, so it is a clearing, not a card.
    vec2 corner = uClearing.xy + uClearing.zw - vec2(18., -34.);
    d = -merge(-d, length((p - corner) * vec2(.72, 1.)) - 168., 60.);
    d = merge(d, trail(p, uRowA, uOpen.x), 46.);
    return merge(d, trail(p, uRowB, uOpen.y), 46.);
  }
  float ragged(vec2 p) {
    return (noise(p / 118.) - .5) * 40. + (noise(p / 37.) - .5) * 17. + (noise(p / 13.) - .5) * 7.;
  }
  float open(vec2 p) {
    // The list's ground also closes along the bottom of the screen.
    float list = -merge(-(p.x - uColumn), -(p.y - uSize.y + 30.), 90.);
    return merge(list, deep(p), 34.) + ragged(p);
  }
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
    float d = open(p);
    float inRow = min(
      box(p, uRowA + vec4(0, 0, 26, 0), 16.) + (1. - uOpen.x) * 60.,
      box(p, uRowB + vec4(0, 0, 26, 0), 16.) + (1. - uOpen.y) * 60.);
    // Inside the list only the chosen row is wet; past its edge the whole hollow is.
    float wet = merge(inRow, deep(p) - 30. * smoothstep(uColumn - 34., uColumn + 20., p.x), 22.);
    vec3 c = mix(uWet, uFern, smoothstep(-.7, .7, wet));
    c *= 1. + (noise(p / 150.) - .5) * .07;
    // The bank stands above the floor and the light comes from the upper left.
    float shade = smoothstep(-16., 12., open(p - vec2(15., 20.)));
    float close = smoothstep(-26., 4., d);
    c *= 1. - .44 * shade - .2 * close;
    c = mix(c, vec3(.045, .150, .085), smoothstep(-2., 10., d));
    // The meter's bed: a shallow trough.
    if (uMeter.z > 1.) {
      float m = box(p, uMeter, uMeter.w * .5);
      float lip = smoothstep(-9., 0., box(p - vec2(2., 5.), uMeter, uMeter.w * .5));
      c = mix(c, uWet * mix(.62, .4, lip), smoothstep(.7, -.7, m));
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
  varying vec3 vColor;

  void main() {
    vec2 p = root.xy;
    vec2 slope = lie.xy;
    float crest = vary.z;
    float grow = smoothstep(-7., 5., open(p));
    grow *= mix(.62, 1., smoothstep(0., 26., open(p)));
    float ground = root.z;
    float size = root.w * 11.6;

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
    float light = form * .95 + face * .22 + (vary.x - .5) * .16;
    if (crest > 1.) light += .16;
    light *= mix(.34, 1., along);
    light *= mix(.38, 1., crest);
    light *= mix(.62, 1., smoothstep(.1, 1., grow));
    light *= 1. - .5 * press;

    vec3 shadow = vec3(.045, .150, .075);
    vec3 mid = mix(vec3(.150, .400, .190), vec3(.330, .480, .110), lie.w);
    vec3 high = mix(vec3(.440, .680, .330), vec3(.740, .800, .270), lie.w);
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

/** The moss, drawn only when something about it has changed. */
export class MossScene {
  private renderer: Renderer;
  private uniforms: Record<string, { value: unknown }>;
  private floor: Mesh;
  private sprigProgram: Program;
  private stalkProgram: Program;
  private growing: Mesh[] = [];
  private queued = 0;

  constructor(canvas: HTMLCanvasElement, lay: Lay) {
    this.renderer = new Renderer({
      canvas,
      antialias: true,
      dpr: Math.min(window.devicePixelRatio, 2),
      powerPreference: 'low-power',
    });
    const { gl } = this.renderer;
    this.uniforms = {
      uSize: { value: [1, 1] },
      uRatio: { value: this.renderer.dpr },
      uFern: { value: rgb(GROUND.fern) },
      uWet: { value: rgb(GROUND.wet) },
      uColumn: { value: 0 },
      uClearing: { value: [0, 0, 1, 1] },
      uRowA: { value: [0, 0, 1, 1] },
      uRowB: { value: [0, 0, 1, 1] },
      uOpen: { value: [0, 0] },
      uMeter: { value: [0, 0, 0, 0] },
      uMeterTo: { value: 0 },
      uTouch: { value: [0, 0, 0] },
      uGrown: { value: 0 },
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
    this.set(lay);
  }

  resize(width: number, height: number) {
    const { gl } = this.renderer;
    this.renderer.setSize(width, height);
    this.uniforms.uSize.value = [width, height];
    for (const mesh of this.growing) mesh.geometry.remove();
    const bed = growBed(width, height);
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

  set(lay: Lay) {
    const u = this.uniforms;
    u.uColumn.value = lay.column;
    u.uClearing.value = lay.clearing;
    u.uRowA.value = lay.trails[0].row;
    u.uRowB.value = lay.trails[1].row;
    u.uOpen.value = [lay.trails[0].open, lay.trails[1].open];
    u.uMeter.value = lay.meter;
    u.uMeterTo.value = lay.meterTo;
    u.uTouch.value = lay.touch;
    u.uGrown.value = lay.grown;
    this.queue();
  }

  private queue() {
    if (this.queued) return;
    this.queued = requestAnimationFrame(() => {
      this.queued = 0;
      this.renderer.render({ scene: this.floor });
      for (const mesh of this.growing) this.renderer.render({ scene: mesh, clear: false });
    });
  }

  dispose() {
    cancelAnimationFrame(this.queued);
    this.renderer.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

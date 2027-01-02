/** Все шейдеры игры. Координаты везде в CSS-пикселях, если не сказано иное. */

const HEAD = `#version 300 es
precision highp float;
`

/** Общие для всех шейдеров значения, см. globals.ts */
const G = `
uniform vec2 uRes;
uniform float uTime;
uniform float uTrip;      // сила искажений 0..1
uniform float uBloom;     // фракталы на пике
uniform float uMerge;     // «Одно целое»
uniform float uDawn;
uniform float uAudio;
uniform float uTop;       // 0 разрез, 1 вид сверху
uniform float uMirror;    // Зеркальник действует на того, кто смотрит
uniform float uHorizon;
uniform float uCell;
uniform float uDt;
uniform vec2 uCenter;     // середина поля
uniform vec3 uCam;        // камера: сдвиг и масштаб
uniform vec3 uWas;        // где точка экрана была в прошлом кадре
uniform vec4 uBike;       // x, y, сила, направление
uniform vec3 uSkyA;
uniform vec3 uSkyB;
uniform vec3 uSkyC;
uniform vec3 uGroundA;
uniform vec3 uGroundB;
uniform vec4 uSpirals[6]; // x, y, сила, знак
uniform vec4 uTitle;      // x, y, ширина, высота
uniform float uTitleOn;
uniform float uFade;      // в финале поле гаснет, остаётся узор
`

const NOISE = `
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; }
  return v;
}
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
vec3 acid(float t) { return 0.55 + 0.45 * cos(6.28318 * (t + vec3(0.0, 0.33, 0.62))); }
vec3 hue(vec3 c, float a) {
  const vec3 k = vec3(0.57735);
  float s = sin(a), q = cos(a);
  return c * q + cross(k, c) * s + k * dot(k, c) * (1.0 - q);
}
`

const PLAYER = `
/** Цвет игрока: на пике плывёт, но розовый остаётся тёплым, а мятный холодным. */
vec3 playerColor(float who, float t) {
  float w = sin(t * 6.28318 + uTime * 0.5) * (0.25 + 0.75 * uTrip);
  vec3 a = mix(vec3(1.0, 0.2, 0.54), w > 0.0 ? vec3(1.0, 0.5, 0.16) : vec3(0.86, 0.24, 1.0), abs(w) * 0.75);
  vec3 b = mix(vec3(0.1, 0.95, 0.74), w > 0.0 ? vec3(0.62, 1.0, 0.25) : vec3(0.16, 0.62, 1.0), abs(w) * 0.75);
  return who < 0.5 ? a : b;
}
`

export const FULL_VS = `${HEAD}
in vec2 aPosition;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform vec2 uRes;
out vec2 vP;
void main() {
  vP = aPosition * uRes;
  gl_Position = vec4((uProjectionMatrix * uWorldTransformMatrix * vec3(vP, 1.0)).xy, 0.0, 1.0);
}`

/* ---------- небо и земля ---------- */

export const BG_FS = `${HEAD}
in vec2 vP;
out vec4 finalColor;
${G}${NOISE}

float hill(float x, float seed, float h) {
  return h * (0.55 * noise(vec2(x * 0.008 + seed, seed)) + 0.3 * noise(vec2(x * 0.021 + seed, 3.0)) + 0.06 * noise(vec2(x * 0.09, seed)));
}

vec3 sky(vec2 p) {
  float h = max(uHorizon, 1.0);
  float y = p.y / h;
  // Дальнее сдвигается меньше ближнего
  float x = (p.x - uCam.x * 0.15 - uRes.x * 0.5) / 390.0;
  // Ленты с афиш: чем сильнее трип, тем они контрастнее и быстрее текут
  vec2 q = vec2(x * 2.2, y * 1.5);
  float w = fbm(q + vec2(uTime * 0.05, -uTime * 0.03));
  float w2 = fbm(q * 1.3 + w * (1.2 + uTrip * 2.2) + uTime * 0.04);
  float bike = 0.0;
  if (uBike.z > 0.0) {
    float behind = (uBike.x - p.x) * uBike.w;
    bike = uBike.z * smoothstep(0.0, 40.0, behind) * exp(-behind / 170.0) * smoothstep(120.0, 0.0, abs(p.y - uBike.y));
    w2 += bike * 0.35 * sin(behind * 0.05 - uTime * 4.0);
  }
  float v = y + (w2 - 0.5) * (0.25 + uTrip * 0.75);
  vec3 col = mix(uSkyA, uSkyB, smoothstep(0.0, 0.62, v));
  col = mix(col, uSkyC, smoothstep(0.55, 1.08, v));
  float bands = sin((v * 7.0 + w2 * 5.0) * (1.0 + uTrip) - uTime * 0.25);
  float edge = smoothstep(-0.25, 0.25, bands);
  vec3 alt = hue(col, 0.9 + 0.5 * sin(uTime * 0.1)) * 1.12;
  col = mix(col, alt, edge * (0.08 + 0.72 * uTrip) * (1.0 - 0.6 * uDawn));

  // Луна к рассвету становится солнцем
  vec2 mp = vec2(uRes.x * (0.5 + 0.27 * (1.0 - uDawn)), h * mix(0.52, 0.8, uDawn));
  float r = length(p - mp) / (h * 0.15 + 8.0);
  float wob = r + 0.035 * uTrip * sin(atan(p.y - mp.y, p.x - mp.x) * 5.0 + uTime * 0.7);
  vec3 moon = mix(vec3(0.93, 0.9, 1.0), vec3(1.0, 0.86, 0.55), uDawn);
  float face = noise((p - mp) * 0.07 + 4.0);
  col = mix(col, moon * (0.78 + 0.25 * face), smoothstep(1.03, 0.98, wob));
  col += moon * 0.3 * exp(-max(wob - 1.0, 0.0) * 1.7);
  float rings = smoothstep(0.35, 0.65, 0.5 + 0.5 * sin(wob * 8.0 - uTime * 0.8));
  col += (acid(wob * 0.16 - uTime * 0.03) - 0.35) * rings * step(1.0, wob) * exp(-(wob - 1.0) * 0.42) * uTrip * 0.55;

  // Звёзды
  vec2 sg = (p - vec2(uCam.x * 0.06, 0.0)) / 21.0;
  vec2 id = floor(sg);
  float n = hash(id);
  vec2 o = fract(sg) - 0.5 - (vec2(hash(id + 7.0), hash(id + 13.0)) - 0.5) * 0.7;
  float tw = 0.65 + 0.35 * sin(uTime * (0.4 + n) + n * 40.0);
  col += step(0.72, n) * smoothstep(0.09, 0.0, length(o)) * tw * (1.0 - uDawn) * step(1.05, wob);

  col = mix(col, acid(w2 * 1.4 + y * 1.5 - uTime * 0.12), bike * 0.75);

  // Холмы
  float far = h - 6.0 - hill(p.x - uCam.x * 0.35 + 40.0, 2.0, h * 0.3);
  float near = h - 2.0 - hill(p.x - uCam.x * 0.7, 9.0, h * 0.13);
  float mist = smoothstep(far - 1.0, far + 1.0, p.y);
  col = mix(col, mix(uSkyB * 0.42, uSkyC * 0.55, smoothstep(far, h, p.y)), mist);
  col = mix(col, uSkyA * 0.35, smoothstep(near - 1.0, near + 1.0, p.y));
  return col;
}

/** Лес сверху: мох и кроны вместо неба */
vec3 moss(vec2 p) {
  vec2 q = (p - uCam.xy) / uCam.z / 46.0;
  float n = fbm(q + fbm(q * 1.7 + uTime * 0.02) * (1.0 + uTrip));
  vec3 col = mix(uGroundA, mix(uSkyB, vec3(0.05, 0.42, 0.26), 0.6) * 1.05, smoothstep(0.2, 0.8, n));
  float line = abs(sin(n * 22.0 - uTime * 0.2));
  return col + uSkyC * 0.22 * smoothstep(0.25, 0.0, line) * (0.4 + uTrip);
}

vec3 fractal(vec2 p) {
  vec2 q = (p - uCenter) / (uCell * 4.6);
  float a = atan(q.y, q.x) + uTime * 0.03;
  float n = 6.0;
  float seg = 6.28318 / n;
  a = abs(mod(a, seg) - seg * 0.5);
  q = length(q) * vec2(cos(a), sin(a));
  float d = 0.0, acc = 0.0;
  for (int i = 0; i < 5; i++) {
    q = abs(q * rot(0.55 + 0.12 * sin(uTime * 0.07))) * 1.42 - vec2(0.62 + 0.05 * uAudio, 0.36);
    d = length(q);
    acc += exp(-4.2 * abs(sin(d * 3.4 - uTime * 0.35))) / (1.0 + float(i) * 0.35);
  }
  return acid(d * 0.22 + length(p - uCenter) / uRes.y - uTime * 0.05) * acc * 0.42;
}

vec3 ground(vec2 p) {
  float depth = (p.y - uHorizon) / max(uRes.y - uHorizon, 1.0);
  vec2 w = (p - uCam.xy) / uCam.z;
  vec2 q = w / 95.0;
  float breathe = sin(uTime * 0.55) * 0.5 + 0.5;
  float n = fbm(q + vec2(0.0, uTime * 0.012) + (0.7 + uTrip * 1.6) * fbm(q * 1.4 - uTime * 0.02));
  vec3 col = mix(uGroundA, uGroundB, smoothstep(0.25, 0.8, n + 0.12 * breathe * uTrip));
  // Пласты: тонкие светящиеся линии, как на срезе агата
  float strata = depth * 9.0 + n * (4.0 + 5.0 * uTrip);
  float l = abs(fract(strata) - 0.5);
  col += mix(uSkyB, uSkyC, n) * smoothstep(0.085, 0.0, l) * (0.06 + 0.3 * uTrip);
  float speck = hash(floor(w / 3.0));
  col += step(0.994, speck) * 0.1 * uSkyC;
  if (uBloom > 0.01) col += fractal(p) * uBloom * (1.5 + 0.5 * uAudio);
  col *= 1.0 - (0.45 - 0.25 * uBloom) * depth;
  // Мох у поверхности
  float lip = exp(-max(p.y - uHorizon, 0.0) / 9.0);
  col += mix(uSkyC, vec3(0.45, 1.0, 0.6), 0.45) * lip * (0.2 + 0.18 * uTrip) * (1.0 - uTop);
  return col;
}

void main() {
  vec2 p = vP;
  p.x = mix(p.x, uRes.x * 0.5 + abs(p.x - uRes.x * 0.5), uMirror);
  for (int i = 0; i < 6; i++) {
    vec4 s = uSpirals[i];
    if (s.z <= 0.0) continue;
    vec2 d = p - s.xy;
    float r = length(d) / (uCell * 2.6);
    float k = smoothstep(1.0, 0.0, r);
    p = s.xy + rot(s.w * k * k * s.z * (4.2 + 0.5 * sin(uTime * 0.4))) * d;
  }
  float lip = uHorizon + (noise(vec2((p.x - uCam.x) / uCam.z * 0.05, 1.0)) - 0.5) * 7.0;
  float g = smoothstep(lip - 1.0, lip + 1.0, p.y);
  vec3 above = uTop < 0.999 ? sky(p) : vec3(0);
  if (uTop > 0.001) above = mix(above, moss(p), uTop);
  vec3 below = ground(p);
  if (uTop > 0.001) below = mix(below, below * 0.75 + moss(p) * 0.3, uTop);
  finalColor = vec4(mix(above, below, g), 1.0);
}`

/* ---------- шлейфы: каждый кадр подмешивается в предыдущий ---------- */

export const FEEDBACK_FS = `${HEAD}
in vec2 vP;
out vec4 finalColor;
uniform sampler2D uPrev;
uniform sampler2D uLight;
${G}${NOISE}
void main() {
  float f = uDt * 60.0;
  vec2 d = vP - uCenter;
  float n = noise(vP / 70.0 + uTime * 0.13) * 6.28318 * 2.0;
  vec2 drift = vec2(cos(n), sin(n)) * (0.15 + 1.05 * uTrip);
  drift.y -= 0.12 + 0.35 * uTrip;
  vec2 q = vP * uWas.z + uWas.xy - drift * f;
  q -= d * (0.0035 * uBloom + 0.0035 * uMerge) * f;
  q = uCenter + rot(0.0035 * uBloom * f) * (q - uCenter);
  vec2 px = 1.6 / uRes;
  vec2 uv = q / uRes;
  vec3 prev = texture(uPrev, uv).rgb * 0.4;
  prev += texture(uPrev, uv + vec2(px.x, 0)).rgb * 0.15;
  prev += texture(uPrev, uv - vec2(px.x, 0)).rgb * 0.15;
  prev += texture(uPrev, uv + vec2(0, px.y)).rgb * 0.15;
  prev += texture(uPrev, uv - vec2(0, px.y)).rgb * 0.15;
  prev = max(hue(prev, 0.022 * uTrip * f), 0.0);
  float keep = pow(mix(0.885, 0.962, uTrip), f);
  vec3 light = texture(uLight, vP / uRes).rgb;
  finalColor = vec4(max(prev * keep - 0.0025, light * 0.85), 1.0);
}`

/* ---------- сборка кадра ---------- */

export const COMPOSITE_FS = `${HEAD}
in vec2 vP;
out vec4 finalColor;
uniform sampler2D uBg;
uniform sampler2D uTrail;
${G}${NOISE}
void main() {
  // Плывёт только то, что вокруг: клетки и нити рисуются позже и ровно
  vec2 w = vec2(sin(vP.y / 47.0 + uTime * 0.6), cos(vP.x / 53.0 + uTime * 0.5));
  vec2 p = vP + w * (0.6 + 5.5 * uTrip);
  vec2 uv = clamp(p / uRes, 0.001, 0.999);
  vec2 off = (vP / uRes - 0.5) * 0.013 * uTrip;
  vec3 col = vec3(texture(uBg, uv + off).r, texture(uBg, uv).g, texture(uBg, uv - off).b);
  vec3 trail = texture(uTrail, vP / uRes).rgb;
  float under = smoothstep(uHorizon - 6.0, uHorizon + 10.0, vP.y);
  col += trail * mix(0.42, 0.62, under) * (0.8 + 0.4 * uAudio);
  vec2 v = vP / uRes - 0.5;
  col *= (1.0 - dot(v, v) * 0.75) * (1.0 - 0.38 * uFade);
  col += (hash(vP + fract(uTime) * 61.0) - 0.5) * 0.03;
  finalColor = vec4(col, 1.0);
}`

/* ---------- клетки ---------- */

export const CELL_VS = `${HEAD}
in vec2 aPosition;
in vec2 aLocal;
in vec4 aInfo; // владелец, подсветка, время смены, корень
in vec4 aMisc; // погасшая 0..1, зерно, под пальцем, чей ход
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
out vec2 vL;
flat out vec4 vInfo;
flat out vec4 vMisc;
void main() {
  vL = aLocal; vInfo = aInfo; vMisc = aMisc;
  gl_Position = vec4((uProjectionMatrix * uWorldTransformMatrix * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
}`

export const CELL_FS = `${HEAD}
in vec2 vL;
flat in vec4 vInfo;
flat in vec4 vMisc;
out vec4 finalColor;
${G}${NOISE}${PLAYER}
float hex(vec2 p, float r) {
  const vec3 k = vec3(-0.866025, 0.5, 0.57735);
  p = abs(p.yx);
  p -= 2.0 * min(dot(k.xy, p), 0.0) * k.xy;
  p -= vec2(clamp(p.x, -k.z * r, k.z * r), r);
  return length(p) * sign(p.y);
}
float seg(vec2 p, vec2 a, vec2 b) {
  vec2 q = p - a, d = b - a;
  return length(q - d * clamp(dot(q, d) / dot(d, d), 0.0, 1.0));
}
void main() {
  float d = hex(vL, 0.465);
  float px = 1.0 / uCell;
  float inside = smoothstep(px * 0.6, -px * 0.6, d);
  float line = smoothstep(px * 1.1, 0.0, abs(d + px));
  float owner = vInfo.x, hi = vInfo.y;
  float t = clamp((uTime - vInfo.z) / 0.7, 0.0, 1.0);
  vec3 col = vec3(0.0);
  float a = 0.0;

  // Тёмная подложка держит поле читаемым на любом фоне
  a = inside * (0.2 + 0.2 * uTrip);
  vec3 rim = mix(vec3(0.62, 0.55, 0.95), uSkyC, 0.35);
  col += rim * line * 0.2;

  if (owner > -0.5) {
    vec3 c = playerColor(owner, vMisc.y);
    float r = length(vL);
    float spread = smoothstep(t * 0.75, t * 0.75 - 0.2, r);
    col += c * inside * spread * (0.13 + 0.16 * smoothstep(-0.25, 0.0, d));
    col += c * line * spread * 0.65;
    a = max(a, inside * spread * 0.42);
  }
  if (vMisc.x > 0.0) {
    float h = smoothstep(0.12, 0.0, abs(fract((vL.x + vL.y) * 5.0) - 0.5) - 0.08);
    col += vec3(0.5, 0.47, 0.6) * inside * (0.05 + 0.12 * h) * vMisc.x;
    col += vec3(0.6, 0.56, 0.7) * line * 0.22 * vMisc.x;
  }

  if (hi > 0.5) {
    float pulse = 0.5 + 0.5 * sin(uTime * 2.6 - length(vL) * 5.0 + vMisc.y * 1.5);
    vec3 me = playerColor(vMisc.w, 0.1);
    float r = length(vL);
    if (hi < 1.5) {            // прорасти
      col += me * smoothstep(0.075, 0.045, r) * (0.55 + 0.35 * pulse);
      col += me * line * (0.28 + 0.2 * pulse);
    } else if (hi < 2.5) {     // перерезать
      vec3 hot = vec3(1.0, 0.93, 0.55);
      float x = min(seg(vL, vec2(-0.13, -0.13), vec2(0.13, 0.13)), seg(vL, vec2(0.13, -0.13), vec2(-0.13, 0.13)));
      a = max(a, smoothstep(0.24, 0.2, r) * 0.75);
      col *= 1.0 - smoothstep(0.24, 0.2, r) * 0.8;
      col += hot * smoothstep(0.04, 0.02, x) * (0.8 + 0.2 * pulse);
      float dash = step(0.5, fract(atan(vL.y, vL.x) * 2.8648 + uTime * 0.25));
      col += hot * smoothstep(px * 2.0, 0.0, abs(d + px)) * dash * 0.85;
    } else if (hi < 3.5) {     // съесть
      vec2 q = vL * vec2(1.0, 1.0) + vec2(0.0, -0.03);
      float drop = length(q - vec2(0.0, 0.0)) - 0.085 * (1.0 - clamp(-q.y * 5.0, 0.0, 0.8));
      drop = min(length(vL - vec2(0, 0.03)) - 0.075, max(abs(vL.x) * 1.7 + (0.0 - vL.y) - 0.115, vL.y - 0.02));
      col += vec3(1.0, 0.78, 0.32) * smoothstep(0.02, -0.01, drop) * (0.7 + 0.3 * pulse);
      col += me * line * (0.28 + 0.2 * pulse);
    } else if (hi < 4.5) {     // место для гриба
      float up = min(seg(vL, vec2(-0.13, 0.05), vec2(0.0, -0.1)), seg(vL, vec2(0.13, 0.05), vec2(0.0, -0.1)));
      col += vec3(1.0, 0.95, 0.8) * smoothstep(0.045, 0.02, up - 0.0) * (0.7 + 0.3 * pulse);
      col += me * smoothstep(px * 2.4, 0.0, abs(d + px)) * (0.6 + 0.4 * pulse);
    } else {                   // центр спирали
      float sp = abs(sin(atan(vL.y, vL.x) * 0.5 + r * 26.0 - uTime));
      col += acid(r + uTime * 0.05 + vMisc.y * 0.1) * smoothstep(0.3, 0.1, r) * smoothstep(0.75, 0.95, sp) * 0.55;
      col += rim * line * 0.35;
    }
  }
  if (vMisc.z > 0.5) {
    vec3 me = playerColor(vMisc.w, 0.1);
    col += (me * 0.35 + 0.1) * inside + mix(me, vec3(1), 0.5) * smoothstep(px * 2.6, 0.0, abs(d + px));
  }
  finalColor = vec4(col, a) * (1.0 - 0.9 * uFade);
}`

/* ---------- нити, корни, деревья ---------- */

export const THREAD_VS = `${HEAD}
in vec2 aPosition;
in vec2 aNormal;
in vec4 aData; // t вдоль, сторона, зерно, волосок
in vec4 aLife; // рождение, длительность, когда погасла, когда убрана
in vec3 aInfo; // вид, глубина от сердца, чьё дерево
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform float uTime;
uniform float uTrip;
uniform float uTop;
out vec4 vData;
out vec4 vLife;
out vec3 vInfo;
out float vHalf;
void main() {
  vData = aData; vLife = aLife; vInfo = aInfo;
  vHalf = length(aNormal);
  vec2 p = aPosition + aNormal;
  float sway = aData.w * aData.x;
  if (aInfo.x < 2.5) {
    // Кончики волосков шевелятся, основа нити стоит на месте
    p += vec2(sin(uTime * 1.3 + aData.z * 40.0 + p.y * 0.06), cos(uTime * 1.1 + aData.z * 31.0 + p.x * 0.06)) * sway * (0.8 + 3.2 * uTrip);
  } else {
    p.x += sin(uTime * 0.5 + aInfo.y * 5.0) * aInfo.y * aInfo.y * (1.0 + 7.0 * uTrip);
  }
  gl_Position = vec4((uProjectionMatrix * uWorldTransformMatrix * vec3(p, 1.0)).xy, 0.0, 1.0);
}`

export const THREAD_FS = `${HEAD}
in vec4 vData;
in vec4 vLife;
in vec3 vInfo;
in float vHalf;
out vec4 finalColor;
${G}${NOISE}${PLAYER}
void main() {
  float t = vData.x, s = vData.y;
  float grown = clamp((uTime - vLife.x) / max(vLife.y, 0.001), 0.0, 1.0);
  grown = 1.0 - pow(1.0 - grown, 2.2);
  float head = grown * 1.06;
  if (t > head) discard;
  float kind = vInfo.x;
  float px = 1.0 / max(vHalf, 0.5);

  if (kind > 2.5) {            // силуэт дерева
    float a = smoothstep(1.0, 1.0 - 1.5 * px, abs(s)) * (1.0 - uTop);
    vec3 c = uSkyA * 0.16 + mix(uSkyB, uSkyC, vInfo.y) * smoothstep(0.35, 1.0, s) * (0.22 + 0.25 * uTrip);
    finalColor = vec4(c * a, a);
    return;
  }

  // Свечение спадает к краям, в середине тонкая сердцевина
  float wide = vData.w > 0.5 ? 0.42 : 0.24;
  float core = smoothstep(wide, wide * 0.3, abs(s));
  float glow = exp(-s * s * 5.0) - 0.0067;
  float tip = smoothstep(0.16, 0.0, head - t) * step(grown, 0.999);

  if (kind > 1.5) {            // корень
    vec3 c = vec3(1.0, 0.66, 0.24);
    float who = vInfo.z;
    if (who > -0.5) c = mix(c, who > 1.5 ? acid(t + uTime * 0.1) : playerColor(who, 0.0), 0.35);
    float body = smoothstep(1.0, 0.8, abs(s));
    float flow = pow(0.5 + 0.5 * sin(t * 24.0 + uTime * 2.2), 6.0);
    float on = who > -0.5 ? 1.0 : 0.22;
    float bark = 0.7 + 0.3 * noise(vec2(t * 40.0, s * 2.5));
    vec3 col = c * (0.16 + 0.12 * on) * body * bark + c * smoothstep(0.55, 1.0, abs(s)) * body * 0.42;
    col += c * core * (0.12 + flow * on * 0.8);
    finalColor = vec4(col, body * 0.8) * (1.0 - 0.75 * uFade);
    return;
  }

  float along = vInfo.y + t;
  vec3 c = playerColor(kind, along * 0.13 + vData.z * 0.12);
  // «Одно целое»: по каждой сети бежит цвет другой
  float guest = smoothstep(0.35, 0.9, sin(along * 1.1 - uTime * 1.5));
  c = mix(c, playerColor(1.0 - kind, along * 0.13), guest * uMerge * 0.85);
  float wave = pow(0.5 + 0.5 * sin(along * 2.4 - uTime * 2.4), 4.0);
  float beads = kind > 0.5 ? 0.72 + 0.28 * sin(along * 26.0) : 1.0; // мятная нить в бусинах, чтобы отличать не только цветом
  float fade = vData.w > 0.5 ? 1.0 - 0.75 * t : 1.0;
  vec3 col = c * glow * (0.3 + 0.4 * wave + 0.25 * uAudio) * fade;
  col += mix(c, vec3(1.0), 0.3 + 0.35 * wave) * core * beads * (0.62 + 0.4 * wave) * fade;
  col += vec3(1.0, 0.95, 0.85) * tip * glow * 1.6;

  if (vLife.z > 0.0) {         // погасла
    float d = clamp((uTime - vLife.z) / 0.9, 0.0, 1.0);
    float g = dot(col, vec3(0.33));
    float gaps = smoothstep(0.32, 0.45, noise(vec2(along * 9.0, vData.z * 50.0)));
    vec3 ash = vec3(0.62, 0.58, 0.74) * core * 0.5 * gaps;
    col = mix(col * (1.0 + 0.8 * sin(d * 3.14)), ash + g * 0.04, d);
  }
  if (vLife.w > 0.0) col *= 1.0 - clamp((uTime - vLife.w) / 0.7, 0.0, 1.0);
  finalColor = vec4(col * (1.0 - 0.85 * uFade), 0.0);
}`

/* ---------- значки: сердца, грибы, глаза, капли ---------- */

export const GLYPH_VS = `${HEAD}
in vec2 aPosition;
in vec2 aLocal;
in vec4 aInfo; // вид, зерно, возраст, прозрачность
in vec4 aMisc; // игрок, a, b, пикселей в единице
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
out vec2 vL;
flat out vec4 vInfo;
flat out vec4 vMisc;
void main() {
  vL = aLocal; vInfo = aInfo; vMisc = aMisc;
  gl_Position = vec4((uProjectionMatrix * uWorldTransformMatrix * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
}`

export const GLYPH_FS = `${HEAD}
in vec2 vL;
flat in vec4 vInfo;
flat in vec4 vMisc;
out vec4 finalColor;
${G}${NOISE}${PLAYER}

vec4 heart(vec2 p, vec3 c) {
  float r = length(p), a = atan(p.y, p.x);
  float beat = 0.5 + 0.5 * sin(uTime * 1.9 + vMisc.x * 3.0);
  float petals = 0.44 + 0.07 * sin(a * 6.0 + uTime * 0.6) + 0.03 * beat;
  vec3 col = c * exp(-r * 3.2) * (0.75 + 0.35 * beat) * smoothstep(1.0, 0.55, r);
  float body = smoothstep(petals, petals - 0.05, r);
  float rings = 0.5 + 0.5 * sin(r * 30.0 - uTime * 2.4 + sin(a * 6.0 + uTime * 0.6) * 1.1);
  vec3 in1 = mix(c * 0.35, mix(c, vec3(1), 0.35), smoothstep(0.35, 0.65, rings));
  col = mix(col, in1, body);
  col += vec3(1.0, 0.96, 0.88) * smoothstep(0.12, 0.05, r);
  return vec4(col, body);
}

/** Гриб сбоку: y = 1 земля, y = -1 верх. p2 — узор на шляпке. */
vec4 mushroom(vec2 p, vec3 c, float kind, float grow) {
  float seed = vInfo.y;
  p.y = 1.0 - (1.0 - p.y) / max(grow, 0.02);
  float bend = (seed - 0.5) * 0.35 + 0.05 * sin(uTime * 0.8 + seed * 9.0) * (0.4 + uTrip);
  float h = (1.0 - p.y) * 0.5;
  p.x -= bend * h * h * 1.4;
  float px = 1.6 / vMisc.w;
  vec4 o = vec4(0);
  // ножка
  float sw = 0.1 + 0.07 * pow(abs(h - 0.35), 1.2) + 0.09 * smoothstep(0.16, 0.0, h);
  float stem = smoothstep(px, -px, abs(p.x) - sw) * step(p.y, 1.0) * smoothstep(-0.25, -0.2, p.y);
  vec3 sc = mix(c, vec3(1.0, 0.95, 0.88), 0.62) * (0.45 + 0.55 * smoothstep(sw, -sw, p.x)) * (0.55 + 0.45 * smoothstep(-0.2, 0.6, p.y));
  o = mix(o, vec4(sc, 1.0), stem);
  // пластинки
  vec2 g = vec2(p.x, p.y + 0.16);
  float gill = smoothstep(px, -px, length(g / vec2(0.72, 0.2)) - 1.0) * step(0.0, g.y);
  vec3 gc = c * 0.28 * (0.6 + 0.4 * sin(atan(g.x, g.y + 0.35) * 46.0));
  o = mix(o, vec4(gc, 1.0), gill);
  // шляпка
  vec2 q = vec2(p.x, p.y + 0.16);
  float wav = 0.03 * sin(p.x * 13.0 + uTime * 1.2 + seed * 8.0);
  float cap = smoothstep(px, -px, length(q / vec2(0.84, 0.76)) - 1.0) * smoothstep(px, -px, q.y - 0.04 - wav);
  vec2 u = vec2(q.x / 0.84, q.y / 0.76);
  vec3 deep = vMisc.x < 0.5 ? vec3(0.92, 0.08, 0.42) : vec3(0.02, 0.5, 0.62);
  vec3 bright = vMisc.x < 0.5 ? vec3(1.0, 0.76, 0.24) : vec3(0.62, 1.0, 0.56);
  deep = hue(deep, 0.35 * uTrip * sin(uTime * 0.4 + seed * 5.0));
  vec3 pat;
  if (kind > 9.5) {
    // Простой гриб: шляпка в крапинку
    vec2 g2 = u * vec2(3.1, 3.4) + vec2(seed * 3.0, 0.3);
    vec2 cell = floor(g2);
    vec2 o2 = fract(g2) - 0.5 - (vec2(hash(cell), hash(cell + 9.0)) - 0.5) * 0.45;
    float dot1 = smoothstep(0.05, -0.05, length(o2) - (0.2 + 0.14 * hash(cell + 3.0)) * (1.0 + 0.08 * sin(uTime * 1.5 + hash(cell) * 9.0)));
    pat = mix(deep, mix(bright, vec3(1.0, 0.97, 0.88), 0.45), dot1);
  } else if (kind < 1.5) {
    // Зеркальник: левая половина отражает правую
    vec2 m = vec2(abs(u.x), u.y);
    float f = m.x * 3.0 + sin(m.y * 7.0 + uTime * 0.7) * 0.7 + fbm(m * 3.0 + uTime * 0.12) * 2.0;
    float b = smoothstep(0.3, 0.7, 0.5 + 0.5 * sin(f * 3.4));
    pat = mix(deep, bright, b);
    pat += smoothstep(0.03, 0.0, abs(u.x)) * 0.5;
  } else {
    // Спиральник
    vec2 m = u - vec2(0.0, -0.42);
    float f = atan(m.y, m.x) + log(length(m) + 0.05) * 5.0 + uTime * 0.9;
    float b = smoothstep(-0.25, 0.25, sin(f * 2.0));
    pat = mix(deep, bright, b);
  }
  float lit = 0.72 + 0.5 * smoothstep(0.9, -0.7, length(u - vec2(-0.3, -0.7)));
  o = mix(o, vec4(pat * lit + c * 0.12, 1.0), cap);
  // ореол
  float r = length(p - vec2(0.0, -0.4));
  o.rgb += c * 0.5 * exp(-r * r * 4.2) * smoothstep(1.0, 0.6, max(abs(vL.x), abs(vL.y))) * (1.0 - o.a) * (0.6 + 0.4 * sin(uTime * 1.4 + seed * 6.0)) * grow;
  return o;
}

/** Гриб сверху */
vec4 capTop(vec2 p, vec3 c, float kind, float grow) {
  float r = length(p) / (0.62 * max(grow, 0.02)), a = atan(p.y, p.x);
  float e = smoothstep(1.0 + 0.04 * sin(a * 9.0 + uTime), 0.94, r);
  vec2 q = p * 4.6 + vec2(0.5 * floor(p.y * 4.6 + 0.5), 0.5);
  float f = kind > 9.5 ? (0.3 - length(fract(q) - 0.5)) * 4.0 : kind < 1.5 ? sin(abs(p.x) * 22.0 + sin(p.y * 9.0 + uTime) * 1.4) : sin(a * 2.0 + log(r + 0.06) * 6.0 + uTime);
  vec3 pat = mix(c * 0.45, mix(c, vec3(1), 0.6), smoothstep(-0.25, 0.25, f));
  return vec4(mix(c * 0.45 * exp(-r * 1.6), pat, e), e);
}

vec4 eye(vec2 p, float open) {
  float seed = vInfo.y;
  float blink = smoothstep(0.0, 0.06, abs(fract(uTime * 0.13 + seed) - 0.5));
  open *= blink;
  float lid = 0.52 * open * (1.0 - p.x * p.x);
  float shape = smoothstep(0.03, -0.03, abs(p.y) - lid) * step(abs(p.x), 1.0);
  vec2 look = vMisc.yz * 0.32;
  float r = length(p - look * vec2(1.0, 0.45));
  vec3 iris = acid(seed + r * 1.6 - uTime * 0.12);
  vec3 col = vec3(1.0, 0.95, 0.85);
  col = mix(col, iris * (0.7 + 0.5 * sin(r * 40.0)), smoothstep(0.42, 0.38, r));
  col = mix(col, vec3(0.03, 0.0, 0.08), smoothstep(0.17, 0.14, r));
  col += smoothstep(0.07, 0.03, length(p - look - vec2(-0.1, -0.12)));
  float rim = smoothstep(0.1, 0.0, abs(abs(p.y) - lid)) * step(abs(p.x), 1.0) * open;
  return vec4(col * shape + acid(seed) * rim * 0.5, max(shape, rim * 0.6));
}

void main() {
  float kind = vInfo.x, age = vInfo.z;
  vec3 c = playerColor(vMisc.x, vInfo.y * 0.3);
  vec2 p = vL;
  vec4 o = vec4(0);
  if (kind < 0.5) o = heart(p, c);
  else if (kind < 2.5 || kind > 9.5) {
    float grow = clamp(vMisc.y, 0.0, 1.3);
    o = uTop < 0.5 ? mushroom(p, c, kind, grow) : capTop(p, c, kind, grow);
    if (vMisc.z > 0.0) {       // погиб
      float g = dot(o.rgb, vec3(0.33));
      o.rgb = mix(o.rgb, vec3(g) * vec3(0.6, 0.55, 0.75), min(vMisc.z * 1.5, 1.0));
    }
  } else if (kind < 3.5) o = eye(p, vMisc.w);
  else if (kind < 4.5) {       // капля сока
    float r = length(p);
    vec3 s = vec3(1.0, 0.76, 0.3);
    o = vec4(s * exp(-r * r * 7.0) * 0.9 + vec3(1.0, 0.95, 0.8) * smoothstep(0.3, 0.12, r), 0.0);
  } else if (kind < 5.5) {     // закрученный участок
    float r = length(p), a = atan(p.y, p.x);
    float turn = a * vMisc.y + log(r + 0.04) * 4.6 - uTime * 0.55;
    float arm = smoothstep(0.72, 1.0, abs(cos(turn * 1.5)));
    float edge = smoothstep(1.0, 0.72, r) * smoothstep(0.02, 0.16, r);
    vec3 s = mix(c, acid(r * 0.7 - uTime * 0.06), 0.55);
    o = vec4(s * arm * edge * 0.34, edge * arm * 0.08);
    // шесть пар входов: одинаковые цвета связаны
    float ring = abs(r - 0.8);
    o.rgb += s * smoothstep(0.02, 0.0, ring) * 0.2;
  } else if (kind < 6.5) {     // пылинка
    o = vec4(c * exp(-dot(p, p) * 6.0), 0.0);
  } else if (kind < 7.5) {     // волна
    float r = length(p);
    float w = smoothstep(0.16, 0.0, abs(r - age)) * (1.0 - age);
    o = vec4(mix(c, vec3(1), 0.25) * w, 0.0);
  } else if (kind < 8.5) {     // крона сверху
    float r = length(p) + 0.06 * sin(atan(p.y, p.x) * 7.0 + vInfo.y * 9.0 + uTime * 0.3);
    float e = smoothstep(0.95, 0.88, r);
    float rings = smoothstep(0.3, 0.7, 0.5 + 0.5 * sin(r * 26.0 - uTime * 0.6));
    o = vec4(mix(uSkyA * 0.6, mix(uSkyB, vec3(0.1, 0.5, 0.35), 0.45), rings * 0.7) * e, e);
  } else {                     // метка входа в спираль
    float r = length(p);
    vec3 s = acid(vMisc.y);
    o = vec4(s * (smoothstep(0.16, 0.06, abs(r - 0.5)) + exp(-r * r * 5.0) * 0.3), 0.0);
  }
  bool stays = (kind > 0.5 && kind < 3.5) || kind > 9.5; // грибы и глаза видны до конца
  finalColor = o * vInfo.w * (stays ? 1.0 : 1.0 - 0.9 * uFade);
}`

/* ---------- споры на рассвете ---------- */

export const SPORE_VS = `${HEAD}
in vec2 aPosition; // откуда
in vec2 aLocal;
in vec2 aTo;       // куда, относительно центра узора
in vec3 aSeed;     // два случайных числа и цвет
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
${G}
uniform float uBurst;
uniform vec2 uPattern;
out vec2 vL;
out float vTint;
out float vA;
float ease(float x) { x = clamp(x, 0.0, 1.0); return x * x * x * (x * (x * 6.0 - 15.0) + 10.0); }
void main() {
  float t = uBurst - aSeed.x * 1.2;
  float up = 1.0 - exp(-max(t, 0.0) * 1.1);
  vec2 p = aPosition;
  p.y -= up * uRes.y * (0.12 + 0.3 * aSeed.y);
  p.x += sin(t * (0.7 + aSeed.y) + aSeed.x * 40.0) * 34.0 * up + (aSeed.x - 0.5) * 190.0 * up;
  float k = ease((t - 1.6 - aSeed.y * 0.8) / 2.6);
  float a = 0.05 * (uBurst - 3.0);
  float breathe = 1.0 + 0.035 * sin(uTime * 0.8 + length(aTo) * 0.03);
  vec2 to = uPattern + mat2(cos(a), sin(a), -sin(a), cos(a)) * aTo * breathe;
  p = mix(p, to, k);
  vL = aLocal; vTint = aSeed.z;
  vA = clamp(t * 2.0, 0.0, 1.0) * (0.55 + 0.45 * sin(uTime * 1.5 + aSeed.x * 60.0));
  gl_Position = vec4((uProjectionMatrix * uWorldTransformMatrix * vec3(p + aLocal * (2.6 + 2.2 * aSeed.y), 1.0)).xy, 0.0, 1.0);
}`

export const SPORE_FS = `${HEAD}
in vec2 vL;
in float vTint;
in float vA;
out vec4 finalColor;
${G}${NOISE}
void main() {
  float r = dot(vL, vL);
  vec3 c = mix(acid(vTint - uTime * 0.03), vec3(1.0, 0.95, 0.85), 0.25);
  finalColor = vec4(c * (exp(-r * 4.0) + 0.6 * exp(-r * 22.0)) * vA, 0.0);
}`

/* ---------- название ---------- */

export const TITLE_FS = `${HEAD}
in vec2 vP;
out vec4 finalColor;
uniform sampler2D uSdf;
${G}${NOISE}
void main() {
  if (uTitleOn < 0.004) discard;
  vec2 p = vP;
  float amp = 3.0 + 7.0 * uTrip;
  p += vec2(sin(vP.y / 38.0 + uTime * 0.7), sin(vP.x / 44.0 - uTime * 0.6)) * amp * 0.6;
  p.y += sin(vP.x / uTitle.z * 6.28318 + uTime * 0.35) * amp;
  vec2 uv = (p - uTitle.xy) / uTitle.zw;
  // За краем текстуры расстояние продолжаем сами, чтобы контуры не обрывались
  vec2 cl = clamp(uv, 0.004, 0.996);
  float over = length((uv - cl) * uTitle.zw);
  float d = (0.5 - texture(uSdf, cl).r) * 2.0 * 0.22 * uTitle.z + over; // <0 внутри букв, в пикселях
  float wob = d + 3.0 * noise(vP / 26.0 + uTime * 0.3);
  float fall = exp(-max(d, 0.0) / 34.0);
  float k = wob / 7.5 - uTime * 0.45;
  float band = smoothstep(0.32, 0.5, abs(fract(k) - 0.5) * 2.0);
  vec3 a = acid(floor(k) * 0.13 + 0.05);
  vec3 col = a * band;
  float al = fall * 0.92 * band;
  al = max(al, smoothstep(9.0, 0.0, d) * 0.9);
  float y = clamp(uv.y, 0.0, 1.0);
  vec3 ink = mix(vec3(1.0, 0.88, 0.35), vec3(1.0, 0.24, 0.52), smoothstep(0.05, 0.95, y + 0.12 * sin(vP.x / 40.0 + uTime)));
  col = mix(col, vec3(0.09, 0.02, 0.16), smoothstep(5.5, 4.0, d));
  col = mix(col, ink, smoothstep(0.8, -0.8, d));
  al = max(al, smoothstep(5.5, 4.0, d));
  al *= uTitleOn;
  finalColor = vec4(col * al, al);
}`

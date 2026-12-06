import * as THREE from 'three';

/**
 * Dusk sky dome shader with twilight vertical gradient, subtle twinkling stars,
 * and a soft moon halo behind the pine clearing.
 */
export function createSkyDomeMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uReducedMotion: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uReducedMotion;
      varying vec3 vWorldDir;

      float hash21(vec2 p) {
        p = fract(p * vec2(234.34, 435.345));
        p += dot(p, p + 34.23);
        return fract(p.x * p.y);
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, 0.0, 1.0);

        vec3 horizon = vec3(0.18, 0.22, 0.36);
        vec3 midSky  = vec3(0.08, 0.14, 0.28);
        vec3 zenith  = vec3(0.03, 0.05, 0.13);

        vec3 col = mix(horizon, midSky, smoothstep(0.0, 0.32, h));
        col = mix(col, zenith, smoothstep(0.28, 0.85, h));

        // Warm dusk glow along western horizon behind Santa
        float duskArc = max(0.0, dot(normalize(vec3(dir.x, 0.0, dir.z)), normalize(vec3(-0.4, 0.0, -0.9))));
        col += vec3(0.22, 0.10, 0.16) * pow(duskArc, 3.0) * (1.0 - smoothstep(0.0, 0.35, h));

        // Moon disc & cold halo
        vec3 moonDir = normalize(vec3(-0.42, 0.48, -0.77));
        float moonDot = max(0.0, dot(dir, moonDir));
        col += vec3(0.45, 0.62, 0.92) * pow(moonDot, 22.0) * 0.45;
        col += vec3(0.95, 0.97, 1.0) * smoothstep(0.9975, 0.999, moonDot);

        // Twinkling starfield above horizon
        if (h > 0.08) {
          vec2 starUv = dir.xz / (dir.y + 0.35) * 42.0;
          vec2 cell = floor(starUv);
          vec2 local = fract(starUv) - 0.5;
          float rnd = hash21(cell);
          if (rnd > 0.94) {
            float d = length(local);
            float twinkle = uReducedMotion > 0.5 ? 0.85 : 0.65 + 0.35 * sin(uTime * 2.4 + rnd * 40.0);
            float star = smoothstep(0.16, 0.01, d) * twinkle * smoothstep(0.08, 0.25, h);
            col += vec3(0.85, 0.92, 1.0) * star;
          }
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * GPU-animated falling snow particles ShaderMaterial (zero per-frame CPU uploads).
 */
export function createSnowParticlesMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uReducedMotion: { value: 0 },
      uHeight: { value: 11.0 },
      uPixelRatio: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      attribute float aSpeed;
      attribute float aPhase;
      attribute float aSize;
      uniform float uTime;
      uniform float uReducedMotion;
      uniform float uHeight;
      uniform float uPixelRatio;
      varying float vAlpha;

      void main() {
        vec3 pos = position;
        float fallSpeed = mix(aSpeed, aSpeed * 0.4, uReducedMotion);
        float y = mod(pos.y - uTime * fallSpeed, uHeight);
        pos.y = y - 0.3;

        float swayAmp = mix(0.32, 0.0, uReducedMotion);
        pos.x += sin(uTime * 0.9 + aPhase) * swayAmp;
        pos.z += cos(uTime * 0.7 + aPhase * 1.3) * swayAmp;

        vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        gl_PointSize = aSize * uPixelRatio * (180.0 / max(1.0, -mvPosition.z));

        // Fade near top and ground
        vAlpha = smoothstep(-0.3, 0.8, pos.y) * (1.0 - smoothstep(uHeight - 2.0, uHeight - 0.3, y));
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vAlpha;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float d = length(c);
        if (d > 0.5) discard;
        float soft = smoothstep(0.5, 0.12, d);
        gl_FragColor = vec4(0.92, 0.96, 1.0, soft * vAlpha * 0.82);
      }
    `,
  });
}

/**
 * Unified post-processing ShaderPass combining vignette and player-side screen effects:
 * Rudolph Goggles fog/wipe, snow splat, sleep darkening, BONK hit flash, and KO white-out.
 */
export const ScreenFxVignetteShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uReducedMotion: { value: 0 },
    uVignetteOffset: { value: 0.95 },
    uVignetteDarkness: { value: 0.65 },
    uGoggles: { value: 0 },
    uGogglesWipe: { value: 0 },
    uSnowSplat: { value: 0 },
    uSleep: { value: 0 },
    uHitFlash: { value: 0 },
    uWhiteout: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uReducedMotion;
    uniform float uVignetteOffset;
    uniform float uVignetteDarkness;
    uniform float uGoggles;
    uniform float uGogglesWipe;
    uniform float uSnowSplat;
    uniform float uSleep;
    uniform float uHitFlash;
    uniform float uWhiteout;
    varying vec2 vUv;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }

    float noise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
        mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
        u.y
      );
    }

    void main() {
      vec2 uv = vUv;
      vec2 centered = uv - 0.5;
      float radial = length(centered);

      // Brief chromatic aberration on rock BONK (disabled in reduced motion)
      float split = uHitFlash * 0.012 * (1.0 - uReducedMotion) * radial;
      vec3 col;
      col.r = texture2D(tDiffuse, uv - centered * split).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv + centered * split).b;

      // Rudolph Goggles dual-lens red tint + frosted fog + wipe-clear reveal
      if (uGoggles > 0.001) {
        float leftDist = length((uv - vec2(0.32, 0.5)) * vec2(1.15, 1.0));
        float rightDist = length((uv - vec2(0.68, 0.5)) * vec2(1.15, 1.0));
        float lensDist = min(leftDist, rightDist);
        float insideLens = 1.0 - smoothstep(0.24, 0.28, lensDist);
        float rim = smoothstep(0.23, 0.255, lensDist) * (1.0 - smoothstep(0.275, 0.30, lensDist));

        // Red-nose tint inside lenses, dark frame outside
        vec3 tinted = mix(col, col * vec3(1.22, 0.76, 0.78) + vec3(0.06, 0.0, 0.0), 0.58 * insideLens);
        float fogPattern = noise(uv * 9.0 + vec2(uTime * 0.15, 0.0));
        float wipeMask = smoothstep(uGogglesWipe - 0.25, uGogglesWipe + 0.05, uv.x);
        float fogAmt = insideLens * (0.35 + 0.45 * fogPattern) * (1.0 - 0.75 * (1.0 - wipeMask));
        tinted = mix(tinted, vec3(0.86, 0.89, 0.96), fogAmt);
        tinted = mix(tinted * 0.28, tinted, insideLens);
        tinted += vec3(0.85, 0.15, 0.15) * rim * 0.65;
        col = mix(col, tinted, uGoggles);
      }

      // Snow splat on camera lens (D02_playerHitPlain)
      if (uSnowSplat > 0.001) {
        float n = noise(uv * 7.5) * 0.55 + noise(uv * 16.0) * 0.45;
        float blobA = 1.0 - smoothstep(0.14, 0.29, length(uv - vec2(0.46, 0.53)) - n * 0.12);
        float blobB = 1.0 - smoothstep(0.10, 0.24, length(uv - vec2(0.60, 0.42)) - n * 0.09);
        float blobC = 1.0 - smoothstep(0.08, 0.20, length(uv - vec2(0.35, 0.39)) - n * 0.08);
        float splat = clamp(max(blobA, max(blobB, blobC)), 0.0, 1.0) * uSnowSplat;
        col = mix(col, vec3(0.91, 0.96, 1.0), splat * 0.92);
      }

      // Rock hit edge flash (D01_playerHitRock)
      if (uHitFlash > 0.001) {
        float edge = smoothstep(0.22, 0.72, radial);
        col = mix(col, vec3(1.0, 0.38, 0.22), edge * uHitFlash * 0.55);
      }

      // Base dusk vignette
      float vig = smoothstep(uVignetteOffset, uVignetteOffset - 0.55, radial * 1.35);
      col *= mix(1.0 - uVignetteDarkness * 0.55, 1.0, vig);

      // Player asleep darkening + drooping eyelids (D03_playerAsleep)
      if (uSleep > 0.001) {
        float lid = smoothstep(0.0, 0.42 * uSleep, uv.y) * smoothstep(1.0, 1.0 - 0.42 * uSleep, uv.y);
        col *= mix(1.0, 0.32 * lid + 0.06, uSleep);
      }

      // KO fade to snowy white-out (D04_playerKO)
      col = mix(col, vec3(0.93, 0.96, 1.0), clamp(uWhiteout, 0.0, 1.0));

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

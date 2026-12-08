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

      // Rudolph Goggles: two wide lenses (frame only at the screen edges) that drop in from the top as
      // uGoggles ramps up, mild red tint, light fog creeping from the lens rims, cleared by the wipe.
      if (uGoggles > 0.001) {
        float drop = (1.0 - smoothstep(0.0, 0.6, uGoggles)) * 0.8;
        vec2 asp = vec2(1.6, 1.0);
        float lensDist = min(
          length((uv - vec2(0.29, 0.52 + drop)) * asp),
          length((uv - vec2(0.71, 0.52 + drop)) * asp)
        );
        float insideLens = 1.0 - smoothstep(0.40, 0.425, lensDist);
        float rim = smoothstep(0.385, 0.405, lensDist) * (1.0 - smoothstep(0.425, 0.445, lensDist));
        vec3 lensCol = col * vec3(1.10, 0.86, 0.86) + vec3(0.035, 0.0, 0.0);
        float fogN = noise(uv * 8.0 + vec2(uTime * 0.12, 0.0));
        float cleared = 1.0 - smoothstep(uGogglesWipe - 0.2, uGogglesWipe + 0.05, uv.x);
        float fogAmt = insideLens * smoothstep(0.16, 0.40, lensDist) * (0.22 + 0.33 * fogN) * (1.0 - 0.8 * cleared);
        lensCol = mix(lensCol, vec3(0.88, 0.90, 0.96), fogAmt);
        vec3 goggled = mix(col * vec3(0.45, 0.24, 0.24), lensCol, insideLens);
        goggled = mix(goggled, vec3(0.80, 0.20, 0.17), rim * 0.85);
        col = mix(col, goggled, clamp(uGoggles, 0.0, 1.0));
      }

      // Snow splat on the camera lens (B04 snow hit -> D02_playerHitPlain). uSnowSplat 0..1 = splat lands,
      // 1..2 = it slides down, drips and melts away.
      if (uSnowSplat > 0.001) {
        float appear = clamp(uSnowSplat, 0.0, 1.0);
        float age = clamp(uSnowSplat - 1.0, 0.0, 1.0);
        vec2 suv = uv + vec2(0.0, age * age * 0.22);
        float n = noise(suv * 7.5) * 0.55 + noise(suv * 16.0) * 0.45;
        float grow = mix(0.6, 1.0, appear);
        float blobA = 1.0 - smoothstep(0.14, 0.29, (length(suv - vec2(0.46, 0.53)) - n * 0.12) / grow);
        float blobB = 1.0 - smoothstep(0.10, 0.24, (length(suv - vec2(0.60, 0.42)) - n * 0.09) / grow);
        float blobC = 1.0 - smoothstep(0.08, 0.20, (length(suv - vec2(0.35, 0.39)) - n * 0.08) / grow);
        float blobs = max(blobA, max(blobB, blobC));
        // Drips run down from the splat as it slides
        float cols = smoothstep(0.55, 0.8, noise(vec2(uv.x * 34.0, 1.7)));
        float dripLen = age * 0.3;
        float drip = cols * smoothstep(0.30 - dripLen, 0.33 - dripLen, suv.y) * (1.0 - smoothstep(0.42, 0.5, suv.y))
          * smoothstep(0.26, 0.32, uv.x) * (1.0 - smoothstep(0.68, 0.74, uv.x));
        // Melt: holes open where the noise is low, then everything fades
        float melt = smoothstep(age * 0.9 - 0.08, age * 0.9 + 0.08, n + 0.15);
        float splat = clamp(max(blobs, drip * 0.85), 0.0, 1.0) * melt * appear * (1.0 - smoothstep(0.55, 1.0, age));
        vec3 snowC = mix(vec3(0.78, 0.85, 0.95), vec3(0.97, 0.99, 1.0), smoothstep(0.3, 0.8, n));
        snowC += step(0.993, hash(floor(uv * vec2(320.0, 180.0)))) * 0.35; // icy glints
        col = mix(col, snowC, splat * 0.94);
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

/**
 * Injects cool moonlight Fresnel rim-lighting and optional snow-sparkle glints
 * into a MeshToonMaterial via onBeforeCompile.
 */
export function injectToonRimAndSparkle(
  mat: THREE.MeshToonMaterial,
  opts: { rimColor?: THREE.ColorRepresentation; rimStrength?: number; sparkle?: number } = {},
): THREE.ShaderMaterial | null {
  const rimCol = new THREE.Color(opts.rimColor ?? 0x8cb8ff);
  const rimStrength = opts.rimStrength ?? 0.28;
  const sparkle = opts.sparkle ?? 0.0;
  let shaderRef: THREE.ShaderMaterial | null = null;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = { value: rimCol };
    shader.uniforms.uRimStrength = { value: rimStrength };
    shader.uniforms.uHoverGlow = { value: 0 };
    shader.uniforms.uSparkle = { value: sparkle };
    shader.uniforms.uTime = { value: 0 };
    mat.userData.rimShader = shader;
    shaderRef = shader as unknown as THREE.ShaderMaterial;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vCustomWorldPos;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vCustomWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform vec3 uRimColor;
         uniform float uRimStrength;
         uniform float uHoverGlow;
         uniform float uSparkle;
         uniform float uTime;
         varying vec3 vCustomWorldPos;
         float snowHash(vec3 p) {
           p = fract(p * 0.3183099 + 0.1);
           p *= 17.0;
           return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
         }`,
      )
      .replace(
        '#include <dithering_fragment>',
        `vec3 viewDirCustom = normalize(vViewPosition);
         float ndotv = max(0.0, dot(viewDirCustom, normalize(normal)));
         float rimFactor = pow(1.0 - ndotv, 3.0);
         gl_FragColor.rgb += uRimColor * rimFactor * uRimStrength;
         if (uHoverGlow > 0.01) {
           float hoverRim = pow(1.0 - ndotv, 2.0);
           gl_FragColor.rgb += vec3(1.0, 0.85, 0.42) * hoverRim * uHoverGlow * 0.95;
         }
         if (uSparkle > 0.01) {
           vec3 cell = floor(vCustomWorldPos * 22.0);
           float rnd = snowHash(cell);
           if (rnd > 0.92) {
             float glint = pow(max(0.0, sin(uTime * 3.2 + rnd * 45.0)), 8.0);
             gl_FragColor.rgb += vec3(0.9, 0.96, 1.0) * glint * uSparkle;
           }
         }
         #include <dithering_fragment>`,
      );
  };
  return shaderRef;
}

/**
 * Custom GLSL heat-haze plume ShaderMaterial for Hair Dryer jet & snow melt.
 */
export function createHeatHazeMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uIntensity: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      uniform float uTime;
      uniform float uIntensity;
      void main() {
        vUv = uv;
        vec3 p = position;
        float shimmer = sin(p.y * 18.0 - uTime * 22.0) * 0.018 * uv.y * uIntensity;
        p.x += shimmer;
        p.z += cos(p.y * 16.0 - uTime * 19.0) * 0.018 * uv.y * uIntensity;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      uniform float uTime;
      uniform float uIntensity;
      void main() {
        float bands = 0.5 + 0.5 * sin(vUv.y * 26.0 - uTime * 24.0);
        float fade = (1.0 - vUv.y) * smoothstep(0.0, 0.15, vUv.y);
        float alpha = fade * (0.28 + 0.42 * bands) * uIntensity;
        vec3 col = mix(vec3(1.0, 0.62, 0.24), vec3(1.0, 0.92, 0.72), bands);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

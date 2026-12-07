import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export interface ColoredPart {
  geo: THREE.BufferGeometry;
  color: THREE.ColorRepresentation;
}

/**
 * Normalizes attributes and merges colored geometry parts into a single BufferGeometry
 * with vertex colors so stylized low-poly props render in 1 draw call.
 */
export function mergeColoredParts(parts: ColoredPart[]): THREE.BufferGeometry {
  if (parts.length === 0) {
    throw new Error('mergeColoredParts requires at least one part');
  }

  const normalized: THREE.BufferGeometry[] = [];
  const tmpColor = new THREE.Color();

  for (const part of parts) {
    const g = part.geo.index ? part.geo.toNonIndexed() : part.geo.clone();
    if (part.geo !== g) {
      part.geo.dispose();
    }

    if (!g.getAttribute('normal')) {
      g.computeVertexNormals();
    }

    const posAttr = g.getAttribute('position');
    const count = posAttr.count;

    if (!g.getAttribute('uv')) {
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }

    // Strip mismatched custom attributes so mergeGeometries never fails
    for (const key of Object.keys(g.attributes)) {
      if (key !== 'position' && key !== 'normal' && key !== 'uv') {
        g.deleteAttribute(key);
      }
    }

    tmpColor.set(part.color);
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      colors[i * 3] = tmpColor.r;
      colors[i * 3 + 1] = tmpColor.g;
      colors[i * 3 + 2] = tmpColor.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    normalized.push(g);
  }

  const merged = mergeGeometries(normalized, false);
  for (const g of normalized) {
    g.dispose();
  }

  if (!merged) {
    throw new Error('mergeGeometries returned null');
  }
  return merged;
}

/** Creates a 4-band toon shading gradient DataTexture. */
export function createToonGradientMap(): THREE.DataTexture {
  const bands = new Uint8Array([70, 140, 210, 255]);
  const tex = new THREE.DataTexture(bands, 4, 1, THREE.RedFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/** Draws rock and snow icons plus numeric counts onto the chalk slate canvas. */
export function drawChalkSlate(
  ctx: CanvasRenderingContext2D,
  remaining: number,
  remainingRocks: number,
): void {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  const plainCount = Math.max(0, remaining - remainingRocks);

  // Chalkboard slate background
  ctx.fillStyle = '#1f2833';
  ctx.fillRect(0, 0, w, h);

  // Subtle chalk smudge vignette
  const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, 40, w * 0.5, h * 0.5, w * 0.65);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.04)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0.25)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Border frame line
  ctx.strokeStyle = 'rgba(235, 240, 248, 0.35)';
  ctx.lineWidth = 5;
  ctx.strokeRect(14, 14, w - 28, h - 28);

  // Title
  ctx.fillStyle = '#e8eef5';
  ctx.font = 'bold 28px "Trebuchet MS", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(`CANNON LOAD (${remaining})`, w / 2, 54);

  // Divider line
  ctx.strokeStyle = 'rgba(235, 240, 248, 0.25)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(40, 72);
  ctx.lineTo(w - 40, 72);
  ctx.stroke();

  // Left side: ROCK icon (jagged polygon) + label + count
  const leftX = w * 0.27;
  ctx.save();
  ctx.translate(leftX, 150);
  ctx.fillStyle = '#9aa5b4';
  ctx.strokeStyle = '#f2f5f9';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(-36, 12);
  ctx.lineTo(-28, -24);
  ctx.lineTo(2, -34);
  ctx.lineTo(34, -18);
  ctx.lineTo(38, 16);
  ctx.lineTo(8, 32);
  ctx.lineTo(-26, 28);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // Cracks on rock for clear silhouette
  ctx.beginPath();
  ctx.moveTo(-12, -16);
  ctx.lineTo(4, 2);
  ctx.lineTo(18, -6);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = '#ff9a9a';
  ctx.font = 'bold 26px "Trebuchet MS", sans-serif';
  ctx.fillText('ROCK', leftX, 214);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 54px "Trebuchet MS", sans-serif';
  ctx.fillText(`${remainingRocks}`, leftX, 274);

  // Right side: SNOW icon (fluffy circle + snowflake spokes) + label + count
  const rightX = w * 0.73;
  ctx.save();
  ctx.translate(rightX, 150);
  ctx.fillStyle = '#dff2ff';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(0, 0, 32, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // Snowflake arms inside
  ctx.strokeStyle = '#6fb8eb';
  ctx.lineWidth = 3;
  for (let a = 0; a < 3; a++) {
    const ang = (a * Math.PI) / 3;
    ctx.beginPath();
    ctx.moveTo(Math.cos(ang) * -20, Math.sin(ang) * -20);
    ctx.lineTo(Math.cos(ang) * 20, Math.sin(ang) * 20);
    ctx.stroke();
  }
  ctx.restore();

  ctx.fillStyle = '#9fe0ff';
  ctx.font = 'bold 26px "Trebuchet MS", sans-serif';
  ctx.fillText('SNOW', rightX, 214);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 54px "Trebuchet MS", sans-serif';
  ctx.fillText(`${plainCount}`, rightX, 274);
}

/** Creates a procedural plank wood-grain CanvasTexture. */
export function createWoodTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#6f4a2e';
  ctx.fillRect(0, 0, 256, 256);

  // Horizontal plank seams
  for (let p = 0; p < 4; p++) {
    const y = p * 64;
    ctx.fillStyle = p % 2 === 0 ? '#764f32' : '#68442a';
    ctx.fillRect(0, y, 256, 62);
    ctx.fillStyle = '#472c18';
    ctx.fillRect(0, y + 62, 256, 2);

    // Grain streaks
    ctx.strokeStyle = 'rgba(58, 34, 18, 0.35)';
    ctx.lineWidth = 2;
    for (let s = 0; s < 6; s++) {
      const sy = y + 8 + s * 9;
      ctx.beginPath();
      ctx.moveTo(0, sy);
      ctx.bezierCurveTo(85, sy + ((s + p) % 2 ? 3 : -3), 170, sy - 2, 256, sy);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1);
  return tex;
}

/** Creates the "NORTH POLE 2 km" wooden sign texture. */
export function createNorthPoleSignTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#7c5333';
  ctx.fillRect(0, 0, 512, 256);

  // Wood plank border
  ctx.strokeStyle = '#4a2e19';
  ctx.lineWidth = 14;
  ctx.strokeRect(7, 7, 498, 242);

  // Snow dust along top edge
  ctx.fillStyle = '#e7f2ff';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(512, 0);
  ctx.lineTo(512, 34);
  ctx.quadraticCurveTo(420, 48, 320, 26);
  ctx.quadraticCurveTo(210, 46, 110, 22);
  ctx.quadraticCurveTo(50, 38, 0, 28);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#fff5dc';
  ctx.font = 'bold 54px "Trebuchet MS", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('NORTH POLE', 256, 124);

  ctx.fillStyle = '#ffd178';
  ctx.font = 'bold 48px "Trebuchet MS", sans-serif';
  ctx.fillText('2 km  ->', 256, 196);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Creates the diegetic "MYSELF" target badge texture. */
export function createMyselfBadgeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#4c3221';
  ctx.fillRect(0, 0, 256, 96);
  ctx.strokeStyle = '#d8b47c';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 248, 88);

  ctx.fillStyle = '#fff6e3';
  ctx.font = 'bold 34px "Trebuchet MS", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('MYSELF', 128, 49);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Centralized toon material & texture library with clean disposal. */
export class MaterialLibrary {
  readonly gradientMap: THREE.DataTexture;
  readonly vertexToon: THREE.MeshToonMaterial;
  readonly woodTable: THREE.MeshToonMaterial;
  readonly snowMat: THREE.MeshToonMaterial;
  readonly hitBoxMat: THREE.MeshBasicMaterial;
  readonly slateCanvas: HTMLCanvasElement;
  readonly slateCtx: CanvasRenderingContext2D;
  readonly slateTexture: THREE.CanvasTexture;
  readonly slateMat: THREE.MeshBasicMaterial;
  readonly northPoleMat: THREE.MeshToonMaterial;
  readonly myselfMat: THREE.MeshBasicMaterial;

  private readonly toonCache = new Map<string, THREE.MeshToonMaterial>();
  private readonly extraMaterials: THREE.Material[] = [];
  private readonly extraTextures: THREE.Texture[] = [];

  constructor() {
    this.gradientMap = createToonGradientMap();

    this.vertexToon = new THREE.MeshToonMaterial({
      color: 0xffffff,
      vertexColors: true,
      gradientMap: this.gradientMap,
    });

    const woodTex = createWoodTexture();
    this.extraTextures.push(woodTex);
    this.woodTable = new THREE.MeshToonMaterial({
      map: woodTex,
      gradientMap: this.gradientMap,
    });

    this.snowMat = new THREE.MeshToonMaterial({
      color: 0xe6f1ff,
      gradientMap: this.gradientMap,
    });

    this.hitBoxMat = new THREE.MeshBasicMaterial({ visible: false });

    this.slateCanvas = document.createElement('canvas');
    this.slateCanvas.width = 512;
    this.slateCanvas.height = 320;
    this.slateCtx = this.slateCanvas.getContext('2d')!;
    drawChalkSlate(this.slateCtx, 0, 0);
    this.slateTexture = new THREE.CanvasTexture(this.slateCanvas);
    this.slateTexture.colorSpace = THREE.SRGBColorSpace;
    this.slateMat = new THREE.MeshBasicMaterial({
      map: this.slateTexture,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    const signTex = createNorthPoleSignTexture();
    this.extraTextures.push(signTex);
    this.northPoleMat = new THREE.MeshToonMaterial({
      map: signTex,
      gradientMap: this.gradientMap,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    const myselfTex = createMyselfBadgeTexture();
    this.extraTextures.push(myselfTex);
    this.myselfMat = new THREE.MeshBasicMaterial({
      map: myselfTex,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
  }

  /** Gets or creates a cached MeshToonMaterial for flat-colored parts. */
  getToon(color: THREE.ColorRepresentation, emissive?: THREE.ColorRepresentation, emissiveIntensity = 0): THREE.MeshToonMaterial {
    const colHex = new THREE.Color(color).getHexString();
    const emHex = emissive !== undefined ? new THREE.Color(emissive).getHexString() : 'none';
    const key = `${colHex}:${emHex}:${emissiveIntensity.toFixed(2)}`;
    const existing = this.toonCache.get(key);
    if (existing) return existing;

    const mat = new THREE.MeshToonMaterial({
      color,
      gradientMap: this.gradientMap,
      emissive: emissive ?? 0x000000,
      emissiveIntensity,
    });
    this.toonCache.set(key, mat);
    return mat;
  }

  /** Creates a dedicated MeshToonMaterial instance (e.g. for animated hover highlights). */
  createUniqueToon(params: THREE.MeshToonMaterialParameters): THREE.MeshToonMaterial {
    const mat = new THREE.MeshToonMaterial({
      gradientMap: this.gradientMap,
      ...params,
    });
    this.extraMaterials.push(mat);
    return mat;
  }

  trackMaterial<T extends THREE.Material>(mat: T): T {
    this.extraMaterials.push(mat);
    return mat;
  }

  updateSlate(remaining: number, remainingRocks: number): void {
    drawChalkSlate(this.slateCtx, remaining, remainingRocks);
    this.slateTexture.needsUpdate = true;
  }

  dispose(): void {
    this.gradientMap.dispose();
    this.vertexToon.dispose();
    this.woodTable.dispose();
    this.snowMat.dispose();
    this.hitBoxMat.dispose();
    this.slateTexture.dispose();
    this.slateMat.dispose();
    this.northPoleMat.dispose();
    this.myselfMat.dispose();

    for (const mat of this.toonCache.values()) {
      mat.dispose();
    }
    this.toonCache.clear();

    for (const mat of this.extraMaterials) {
      mat.dispose();
    }
    for (const tex of this.extraTextures) {
      tex.dispose();
    }
  }
}

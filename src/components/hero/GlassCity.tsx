import { useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Environment, MeshReflectorMaterial } from "@react-three/drei";
import { Bloom, EffectComposer, Vignette } from "@react-three/postprocessing";
import * as THREE from "three";

/**
 * Invented financial district at dusk whose skyline rises left→right like a market chart.
 * Scroll progress (0–1) is read from a ref, never React state. Windows are drawn in the tower
 * shader (world-space grid, per-window hash), so lights "load" building by building with no
 * per-frame CPU work beyond one uniform.
 */

const SEED = 20261204;
function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export interface Tower { x: number; z: number; w: number; d: number; h: number; y0: number; order: number; seed: number }
export const HERO_TOWER = { x: 2.4, z: 0.6, w: 1.6, d: 1.6, h: 10.5 };

/** Towers plus stepped crowns (set-backs) so the skyline reads as architecture, not boxes. */
export function buildCity(count: number): Tower[] {
  const r = rng(SEED);
  const towers: Tower[] = [];
  const span = 30;
  const add = (t: Omit<Tower, "y0" | "seed">) => {
    const seed = r();
    towers.push({ ...t, y0: 0, seed });
    if (t.h > 3.5 && r() < 0.55) {
      const k = 0.62 + r() * 0.18, ch = t.h * (0.12 + r() * 0.16);
      towers.push({ x: t.x, z: t.z, w: t.w * k, d: t.d * k, h: ch, y0: t.h, order: t.order, seed: seed + 0.37 });
      if (r() < 0.35) towers.push({ x: t.x, z: t.z, w: t.w * k * 0.55, d: t.d * k * 0.55, h: ch * 0.7, y0: t.h + ch, order: t.order, seed: seed + 0.71 });
    }
  };
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const x = -span / 2 + t * span + (r() - 0.5) * 0.9;
    const back = r() < 0.4;
    const z = (back ? -9 : -4) + r() * 6;
    if (Math.abs(x - HERO_TOWER.x) < 2 && Math.abs(z - HERO_TOWER.z) < 2.2) continue;
    const trend = 1.4 + Math.pow(t, 1.15) * 10.5;       // rising chart
    const short = r() < 0.2 ? 0.42 : 1;                   // a few shorter towers for realism
    const h = Math.max(1, trend * short * (0.72 + r() * 0.5) * (back ? 0.9 : 1));
    add({ x, z, w: 0.8 + r() * 1.0, d: 0.8 + r() * 1.0, h, order: t });
  }
  // A low foreground row for depth (no chart role).
  for (let i = 0; i < Math.round(count * 0.3); i++) {
    const x = -span / 2 + r() * (span * 0.32), z = 3.5 + r() * 4;   // left side only: never between the camera and the hero tower
    add({ x, z, w: 0.9 + r() * 1.2, d: 0.9 + r() * 1.2, h: 0.8 + r() * 1.8, order: 0.15 + r() * 0.5 });
  }
  add({ ...HERO_TOWER, order: 0.9 });
  return towers;
}

/* ---------- tower material: reflective glass with a shader window grid ---------- */

function useTowerMaterial(mobile: boolean, progress: MutableRefObject<number>) {
  const uniforms = useMemo(() => ({ uProgress: { value: 0 } }), []);
  const material = useMemo(() => {
    const m = new THREE.MeshPhysicalMaterial({ color: "#0c1a2e", metalness: 0.85, roughness: mobile ? 0.2 : 0.08, envMapIntensity: 1.6, clearcoat: mobile ? 0 : 0.6, clearcoatRoughness: 0.15 });
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uProgress = uniforms.uProgress;
      shader.vertexShader = `attribute float aOrder; attribute float aSeed; varying vec3 vWPos; varying vec3 vNW; flat varying float vOrder; flat varying float vSeed;\n` +
        shader.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>
          vec4 wp = vec4(transformed, 1.0);
          vec3 nn = objectNormal;
          #ifdef USE_INSTANCING
            wp = instanceMatrix * wp; nn = mat3(instanceMatrix) * nn;
          #endif
          wp = modelMatrix * wp; vWPos = wp.xyz; vNW = normalize(mat3(modelMatrix) * nn); vOrder = aOrder; vSeed = aSeed;`);
      shader.fragmentShader = `uniform float uProgress; varying vec3 vWPos; varying vec3 vNW; flat varying float vOrder; flat varying float vSeed;
        float h21(vec2 p){ p = mod(floor(p + 0.5), 1024.0); return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }\n` +
        shader.fragmentShader
          .replace("#include <color_fragment>", `#include <color_fragment>
            float isWall = step(abs(vNW.y), 0.5);
            float uCoord = abs(vNW.x) > 0.5 ? vWPos.z : vWPos.x;
            vec2 cellSize = vec2(0.13, 0.25);
            vec2 g = vec2(uCoord, vWPos.y) / cellSize;
            vec2 cell = floor(g); vec2 f = fract(g);
            vec2 aa = max(fwidth(g), vec2(1e-4)) * 1.2;
            float px = smoothstep(0.12 - aa.x, 0.12 + aa.x, f.x) * (1.0 - smoothstep(0.88 - aa.x, 0.88 + aa.x, f.x));
            float py = smoothstep(0.22 - aa.y, 0.22 + aa.y, f.y) * (1.0 - smoothstep(0.8 - aa.y, 0.8 + aa.y, f.y));
            float detail = 1.0 - smoothstep(0.35, 0.7, max(aa.x, aa.y));       // fade the grid where it would alias
            float pane = px * py * isWall * step(0.3, vWPos.y) * detail;
            float mullion = (1.0 - pane) * isWall;
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.6 + vec3(0.01, 0.025, 0.04), mullion * 0.6);`)
          .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
            {
              float sd = floor(vSeed * 997.0);
              float hw = h21(cell + vec2(sd, abs(vNW.x) > 0.5 ? 31.0 : 0.0));
              float hw2 = h21(cell.yx * 1.7 + vec2(7.0, sd * 3.0));
              float litAt = 0.04 + vOrder * 0.7 + hw * 0.18;
              float dusk = step(0.955, hw);                                  // a sparse handful lit at dusk
              float band = h21(vec2(floor(cell.y / 2.0), sd + 11.0));       // whole office floors on or off, like a real tower at night
              float on = max(dusk, smoothstep(litAt, litAt + 0.05, uProgress)) * step(0.72, hw2) * step(0.35, band);   // ~18% lit, grouped by floor
              vec3 warm = vec3(1.0, 0.86, 0.62), cool = vec3(0.45, 0.92, 1.0);
              vec3 lit = mix(cool, warm, step(0.86, hw2)) * (0.5 + hw * 0.55);   // dimmer → bloom halos stay tight
              totalEmissiveRadiance += lit * on * pane;
              totalEmissiveRadiance += vec3(0.0, 0.012, 0.02) * pane;        // faint interior glow on unlit panes
            }`);
    };
    m.customProgramCacheKey = () => `glass-windows-${mobile ? "m" : "d"}`;
    return m;
  }, [mobile, uniforms]);
  useFrame(() => { uniforms.uProgress.value = progress.current; });
  return material;
}

function City({ towers, progress, mobile }: { towers: Tower[]; progress: MutableRefObject<number>; mobile: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const material = useTowerMaterial(mobile, progress);
  const geometry = useMemo(() => {
    const g = new THREE.BoxGeometry(1, 1, 1);
    g.setAttribute("aOrder", new THREE.InstancedBufferAttribute(new Float32Array(towers.map(t => t.order)), 1));
    g.setAttribute("aSeed", new THREE.InstancedBufferAttribute(new Float32Array(towers.map(t => t.seed)), 1));
    return g;
  }, [towers]);
  useEffect(() => {
    const o = new THREE.Object3D();
    towers.forEach((t, i) => { o.position.set(t.x, t.y0 + t.h / 2, t.z); o.scale.set(t.w, t.h, t.d); o.updateMatrix(); ref.current!.setMatrixAt(i, o.matrix); });
    ref.current!.instanceMatrix.needsUpdate = true;
    ref.current!.computeBoundingSphere();
  }, [towers]);
  // Thin cyan edge lines on the tallest towers only (restraint reads as premium).
  const edges = useMemo(() => {
    const pts: number[] = [];
    for (const t of towers) {
      if (t.h + t.y0 < 6 || t.y0 > 0) continue;
      const x0 = t.x - t.w / 2, x1 = t.x + t.w / 2, z0 = t.z - t.d / 2, z1 = t.z + t.d / 2, y = t.h;
      for (const [a, b] of [[x0, z1], [x1, z1], [x1, z0]] as const) pts.push(a, 0, b, a, y, b);
      pts.push(x0, y, z1, x1, y, z1, x1, y, z1, x1, y, z0);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3)); return g;
  }, [towers]);
  return (
    <group>
      <instancedMesh ref={ref} args={[geometry, material, towers.length]} frustumCulled={false} />
      <lineSegments geometry={edges}><lineBasicMaterial color="#67E8F9" transparent opacity={0.16} /></lineSegments>
    </group>
  );
}

/* ---------- sky, haze, stars ---------- */

const DUSK = { top: new THREE.Color("#0f1d36"), mid: new THREE.Color("#1d3b5a"), glow: new THREE.Color("#3fb6c4") };
const NIGHT = { top: new THREE.Color("#050a15"), mid: new THREE.Color("#0b1a2c"), glow: new THREE.Color("#1b6f7d") };

function Sky({ progress }: { progress: MutableRefObject<number> }) {
  const mat = useMemo(() => new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: DUSK.top.clone() }, mid: { value: DUSK.mid.clone() }, glow: { value: DUSK.glow.clone() }, k: { value: 1 } },
    vertexShader: "varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
    fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 glow; uniform float k; varying vec3 vP;
      void main(){
        float y = vP.y;
        vec3 c = mix(mid, top, smoothstep(0.0, 0.55, y));
        c += glow * exp(-abs(y - 0.01) * 14.0) * 0.55 * k;          // horizon glow
        c += glow * exp(-abs(y - 0.01) * 60.0) * 0.35 * k;          // tight bright band
        c = mix(c, mid * 0.6, smoothstep(0.0, -0.2, y));
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }), []);
  const { scene } = useThree();
  const fogColor = useMemo(() => new THREE.Color(), []);
  useFrame(() => {
    const p = progress.current;
    mat.uniforms.top.value.copy(DUSK.top).lerp(NIGHT.top, p);
    mat.uniforms.mid.value.copy(DUSK.mid).lerp(NIGHT.mid, p);
    mat.uniforms.glow.value.copy(DUSK.glow).lerp(NIGHT.glow, p);
    mat.uniforms.k.value = 1 - p * 0.35;
    // Fog = the sky's colour right at the horizon, so distant ground melts into the glow with no seam.
    if (scene.fog) (scene.fog as THREE.FogExp2).color.copy(fogColor.copy(mat.uniforms.glow.value).multiplyScalar(0.48 * mat.uniforms.k.value).add(mat.uniforms.mid.value));
  });
  return <mesh material={mat} renderOrder={-1}><sphereGeometry args={[340, 48, 24]} /></mesh>;
}

/* ---------- studio strips: graded softboxes baked into the environment ----------
   A real strip box reads in a mirror as a long streak that is hot at one end and falls off,
   so each panel carries a vertical brightness ramp. Reflected in the glass this paints the long,
   graded vertical highlights that make the towers read as crisp glass instead of flat cards.
   (Technique adapted from the GetLayers "Glass Spires" scene; geometry and palette are ours.) */
function Strip({ color, intensity, position, rotation = [0, 0, 0], scale, ramp = 1 }: {
  color: string; intensity: number; position: [number, number, number]; rotation?: [number, number, number]; scale: [number, number]; ramp?: number;
}) {
  const mat = useMemo(() => new THREE.ShaderMaterial({
    side: THREE.DoubleSide, toneMapped: false, fog: false,
    uniforms: { uCol: { value: new THREE.Color(color).multiplyScalar(intensity) }, uRamp: { value: ramp } },
    vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
    fragmentShader: `varying vec2 vUv; uniform vec3 uCol; uniform float uRamp;
      void main(){
        float edge = smoothstep(0.0,0.08,vUv.x)*(1.0-smoothstep(0.92,1.0,vUv.x))*smoothstep(0.0,0.05,vUv.y)*(1.0-smoothstep(0.95,1.0,vUv.y));
        float ramp = mix(1.0, pow(max(vUv.y, 1e-4), 2.4) * 1.4 + 0.02, uRamp);
        gl_FragColor = vec4(uCol * ramp * edge, 1.0);
      }`,
  }), [color, intensity, ramp]);
  return <mesh position={position} rotation={rotation} scale={[scale[0], scale[1], 1]} material={mat}><planeGeometry args={[1, 1]} /></mesh>;
}

/* ---------- ground mist: low, backlit haze wrapping the tower feet ----------
   One instanced mesh of upright, camera-facing cards (cylindrical billboards) with fbm noise.
   Additive and very dim, so no sorting artefacts and almost no cost. */
function GroundMist({ count, progress }: { count: number; progress: MutableRefObject<number> }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const mat = useMemo(() => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    uniforms: { uTime: { value: 0 }, uColA: { value: new THREE.Color("#0b2233") }, uColB: { value: new THREE.Color("#3fa9b8") }, uK: { value: 1 } },
    vertexShader: `attribute float aSeed; varying vec2 vUv; varying float vSeed; varying float vDist;
      void main(){
        vUv = uv; vSeed = aSeed;
        vec3 c = (modelMatrix * instanceMatrix * vec4(0.0,0.0,0.0,1.0)).xyz;
        float w = length(instanceMatrix[0].xyz), h = length(instanceMatrix[1].xyz);
        vec3 right = normalize(vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]));
        vec3 wp = c + right * position.x * w + vec3(0.0,1.0,0.0) * (position.y + 0.5) * h;
        vec4 mv = viewMatrix * vec4(wp,1.0);
        vDist = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `uniform float uTime; uniform vec3 uColA; uniform vec3 uColB; uniform float uK;
      varying vec2 vUv; varying float vSeed; varying float vDist;
      float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
      float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
        return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
      float fbm(vec2 p){ float a=0.5, s=0.0; for(int i=0;i<4;i++){ s+=a*n(p); p*=2.03; a*=0.5; } return s; }
      void main(){
        vec2 p = vUv * vec2(2.2, 1.1) + vec2(vSeed * 13.0 + uTime * 0.05, -uTime * 0.02);
        float d = fbm(p + fbm(p * 0.7 + uTime * 0.03));
        float side = smoothstep(0.0, 0.35, vUv.x) * (1.0 - smoothstep(0.65, 1.0, vUv.x));
        float rise = pow(max(1.0 - vUv.y, 0.0), 1.6);
        float near = smoothstep(2.0, 18.0, vDist);              // fade out right in front of the lens
        float a = smoothstep(0.35, 0.85, d) * side * rise * near * 0.32 * uK;
        vec3 col = mix(uColA, uColB, vUv.y * 0.6 + d * 0.5);
        gl_FragColor = vec4(col * a, 1.0);
      }`,
  }), []);
  useEffect(() => {
    const m = ref.current; if (!m) return;
    const r = rng(SEED + 7), o = new THREE.Object3D();
    const seeds = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      o.position.set(-24 + r() * 48, 0, -14 + r() * 28);
      o.scale.set(9 + r() * 7, 1.6 + r() * 1.6, 1);
      o.updateMatrix(); m.setMatrixAt(i, o.matrix); seeds[i] = r();
    }
    m.geometry.setAttribute("aSeed", new THREE.InstancedBufferAttribute(seeds, 1));
    m.instanceMatrix.needsUpdate = true;
  }, [count]);
  useFrame((_, dt) => {
    mat.uniforms.uTime.value += Math.min(dt, 0.05);
    mat.uniforms.uK.value = 1 - progress.current * 0.4;
  });
  return <instancedMesh ref={ref} args={[undefined, undefined, count]} material={mat} frustumCulled={false} renderOrder={2}><planeGeometry args={[1, 1]} /></instancedMesh>;
}

function Stars({ count }: { count: number }) {
  const geo = useMemo(() => {
    const r = rng(SEED + 5), a = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const th = r() * Math.PI * 2, ph = 0.12 + r() * 0.9;
      a.set([Math.cos(th) * Math.cos(ph) * 320, Math.sin(ph) * 320, Math.sin(th) * Math.cos(ph) * 320], i * 3);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(a, 3)); return g;
  }, [count]);
  return <points geometry={geo}><pointsMaterial color="#cfe9ff" size={0.6} sizeAttenuation={false} transparent opacity={0.5} depthWrite={false} fog={false} /></points>;
}

/* ---------- camera: wide establishing shot → glide in → three-quarter view beside the hero tower ---------- */

const PATH = new THREE.CatmullRomCurve3([
  new THREE.Vector3(-3.5, 6.6, 28),
  new THREE.Vector3(-1, 6.8, 22),
  new THREE.Vector3(HERO_TOWER.x + 4, 6.4, HERO_TOWER.z + 21),
  new THREE.Vector3(HERO_TOWER.x + 9.5, 6.0, HERO_TOWER.z + 18),
], false, "centripetal");
const LOOK_A = new THREE.Vector3(1.5, 5.4, -2), LOOK_B = new THREE.Vector3(HERO_TOWER.x - 2.5, 5.8, HERO_TOWER.z - 2);

function CameraRig({ progress, pointer }: { progress: MutableRefObject<number>; pointer: MutableRefObject<{ x: number; y: number }> }) {
  const s = useRef(0), v = useRef(0), par = useRef({ x: 0, y: 0 });
  const pos = useMemo(() => new THREE.Vector3(), []), look = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera }, delta) => {
    const dt = Math.min(delta, 1 / 30);
    // Critically damped spring toward scroll progress: smooth start and stop, no stepping.
    const w = 7, x = s.current - progress.current;
    v.current += (-w * w * x - 2 * w * v.current) * dt; s.current += v.current * dt;
    par.current.x += (pointer.current.x - par.current.x) * (1 - Math.exp(-2.5 * dt));
    par.current.y += (pointer.current.y - par.current.y) * (1 - Math.exp(-2.5 * dt));
    const e = THREE.MathUtils.clamp(s.current, 0, 1), k = e * e * (3 - 2 * e);
    PATH.getPoint(k, pos); look.lerpVectors(LOOK_A, LOOK_B, k);
    pos.x += par.current.x * 0.6; pos.y -= par.current.y * 0.35;   // gentle cursor parallax
    camera.position.copy(pos); camera.lookAt(look);
  });
  return null;
}

function Ready({ onReady }: { onReady: () => void }) {
  const n = useRef(0);
  useFrame(() => { if (++n.current === 3) onReady(); });
  return null;
}

export default function GlassCity({ progress, mobile, active }: { progress: MutableRefObject<number>; mobile: boolean; active: boolean }) {
  const towers = useMemo(() => buildCity(mobile ? 34 : 70), [mobile]);
  const pointer = useRef({ x: 0, y: 0 });
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (mobile) return;
    const on = (e: PointerEvent) => { pointer.current = { x: e.clientX / window.innerWidth - 0.5, y: e.clientY / window.innerHeight - 0.5 }; };
    window.addEventListener("pointermove", on, { passive: true });
    return () => window.removeEventListener("pointermove", on);
  }, [mobile]);
  return (
    <div className="absolute inset-0 transition-opacity duration-1000" style={{ opacity: ready ? 1 : 0 }} data-scene-ready={ready ? "" : undefined}>
      <Canvas frameloop={active ? "always" : "never"} dpr={mobile ? 1 : [1, 1.75]} camera={{ fov: 38, near: 0.1, far: 800, position: PATH.points[0].toArray() }}
        gl={{ antialias: false, powerPreference: "high-performance", toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.05 }}>
        <fogExp2 attach="fog" args={["#1d3b5a", 0.011]} />
        <Sky progress={progress} />
        <Stars count={mobile ? 120 : 260} />
        <hemisphereLight args={["#3d6a8f", "#05080f", 0.35]} />
        <directionalLight position={[-14, 12, -24]} intensity={1.2} color="#6fdcec" />
        {/* Studio-style environment: soft strips the glass can reflect (generated locally, no network). */}
        <Environment resolution={mobile ? 64 : 256} frames={1}>
          <color attach="background" args={["#04070d"]} />
          {/* horizon band: the dusk glow the glass picks up low on every face */}
          <Strip color="#3fb6c4" intensity={1.5} position={[0, 1.5, -60]} scale={[160, 7]} ramp={0} />
          {/* soft overhead sky fill */}
          <Strip color="#7aa6d6" intensity={0.55} position={[0, 40, 0]} rotation={[Math.PI / 2, 0, 0]} scale={[80, 80]} ramp={0} />
          {/* tall graded strips → long vertical streaks down the glass */}
          <Strip color="#e6fbff" intensity={3.2} position={[-30, 10, 8]} rotation={[0, Math.PI / 2, 0]} scale={[5, 34]} />
          <Strip color="#cfefff" intensity={2.4} position={[-18, 10, -30]} rotation={[0, 0.5, 0]} scale={[3, 30]} />
          <Strip color="#bfe6ff" intensity={2.0} position={[22, 10, -28]} rotation={[0, -0.6, 0]} scale={[2.4, 30]} />
          {/* strips BEHIND the camera: the camera-facing glass mirrors these, so the streaks land on the faces we see */}
          <Strip color="#e8fbff" intensity={2.6} position={[-12, 12, 36]} rotation={[0, Math.PI, 0]} scale={[3.2, 36]} />
          <Strip color="#d6f2ff" intensity={2.0} position={[14, 12, 32]} rotation={[0, Math.PI, 0]} scale={[2.2, 34]} />
          {/* one warm accent so the dusk isn't monochrome */}
          <Strip color="#ffd2a0" intensity={1.4} position={[30, 7, -8]} rotation={[0, -Math.PI / 2, 0]} scale={[4, 22]} />
          {/* teal side floods colour the glass between the streaks */}
          <Strip color="#2f8fa8" intensity={1.1} position={[34, 4, 14]} rotation={[0, -Math.PI / 2.2, 0]} scale={[14, 26]} />
          <Strip color="#235f86" intensity={0.9} position={[-34, 4, 20]} rotation={[0, Math.PI / 2.2, 0]} scale={[14, 26]} />
        </Environment>
        <GroundMist count={mobile ? 14 : 34} progress={progress} />
        <City towers={towers} progress={progress} mobile={mobile} />
        <mesh rotation-x={-Math.PI / 2} position={[0, 0, 0]}>
          <planeGeometry args={[900, 900]} />
          {mobile
            ? <meshStandardMaterial color="#060c17" roughness={0.3} metalness={0.7} />
            : <MeshReflectorMaterial resolution={768} mirror={0.6} blur={[400, 120]} mixBlur={1.2} mixStrength={3.2} roughness={0.9} depthScale={0.8} minDepthThreshold={0.2} maxDepthThreshold={1.4} color="#060c17" metalness={0.6} />}
        </mesh>
        <CameraRig progress={progress} pointer={pointer} />
        <Ready onReady={() => setReady(true)} />
        {!mobile && !(typeof window !== "undefined" && window.location.search.includes("nofx")) && (
          <EffectComposer multisampling={4}>
            <Bloom mipmapBlur intensity={0.85} luminanceThreshold={0.85} luminanceSmoothing={0.2} radius={0.7} />
            <Vignette offset={0.28} darkness={0.6} />
          </EffectComposer>
        )}
      </Canvas>
    </div>
  );
}

import { useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { MeshReflectorMaterial } from "@react-three/drei";
import { Bloom, EffectComposer, Vignette } from "@react-three/postprocessing";
import * as THREE from "three";

/** Invented financial district whose skyline rises left→right like a market chart. Scroll progress (0–1) is read from a ref, never React state. */

const SEED = 20261204;
function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export interface Tower { x: number; z: number; w: number; d: number; h: number; order: number }
export const HERO_TOWER = { x: 2.2, z: 0.4, w: 1.5, d: 1.5, h: 9.5 };

export function buildCity(count: number): Tower[] {
  const r = rng(SEED);
  const towers: Tower[] = [];
  const span = 26;
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    const x = -span / 2 + t * span + (r() - 0.5) * 0.8;
    const z = -8 + r() * 10 - (r() < 0.35 ? 4 : 0);
    if (Math.abs(x - HERO_TOWER.x) < 1.6 && Math.abs(z - HERO_TOWER.z) < 1.6) continue;
    const trend = 1.6 + t * 9.5;                  // rising chart
    const short = r() < 0.18 ? 0.45 : 1;           // a few shorter towers for realism
    const h = Math.max(1, trend * short * (0.75 + r() * 0.45) * (z < -6 ? 0.85 : 1));
    towers.push({ x, z, w: 0.7 + r() * 0.9, d: 0.7 + r() * 0.9, h, order: t });
  }
  towers.push({ ...HERO_TOWER, order: 0.92 });
  return towers;
}

const NIGHT_TOP = new THREE.Color("#060B16"), DUSK_TOP = new THREE.Color("#111A2C");
const NIGHT_BOT = new THREE.Color("#0B1220"), DUSK_BOT = new THREE.Color("#1A2A3F");
const WIN_OFF = new THREE.Color("#0E1828"), WIN_ON = new THREE.Color("#22D3EE"), WIN_WARM = new THREE.Color("#7FE8F7");

function Sky({ progress }: { progress: MutableRefObject<number> }) {
  const mat = useMemo(() => new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: DUSK_TOP.clone() }, bottom: { value: DUSK_BOT.clone() }, glow: { value: 1 } },
    vertexShader: "varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
    fragmentShader: "uniform vec3 top; uniform vec3 bottom; uniform float glow; varying vec3 vP; void main(){ float h = clamp(vP.y*1.6+0.15,0.0,1.0); vec3 c = mix(bottom, top, h); float hz = exp(-abs(vP.y-0.02)*18.0); c += vec3(0.05,0.28,0.32)*hz*0.35*glow; gl_FragColor = vec4(c,1.0); }",
  }), []);
  const { scene } = useThree();
  useFrame(() => {
    const p = progress.current;
    mat.uniforms.top.value.copy(DUSK_TOP).lerp(NIGHT_TOP, p);
    mat.uniforms.bottom.value.copy(DUSK_BOT).lerp(NIGHT_BOT, p);
    mat.uniforms.glow.value = 1 - p * 0.55;
    if (scene.fog) (scene.fog as THREE.Fog).color.copy(mat.uniforms.bottom.value);
  });
  return <mesh material={mat}><sphereGeometry args={[120, 32, 16]} /></mesh>;
}

function City({ towers, progress, mobile }: { towers: Tower[]; progress: MutableRefObject<number>; mobile: boolean }) {
  const glassRef = useRef<THREE.InstancedMesh>(null);
  const winRef = useRef<THREE.InstancedMesh>(null);

  const windows = useMemo(() => {
    const r = rng(SEED + 7), list: { m: THREE.Matrix4; on: number; warm: boolean }[] = [];
    const o = new THREE.Object3D();
    for (const t of towers) {
      const floors = Math.floor(t.h / 0.42), cols = Math.max(2, Math.floor(t.w / 0.26));
      const faces = mobile ? 1 : 2;
      for (let f = 0; f < faces; f++) {
        const n = f === 0 ? cols : Math.max(2, Math.floor(t.d / 0.26));
        for (let fl = 1; fl < floors; fl++) for (let c = 0; c < n; c++) {
          if (r() < 0.25) continue;
          const u = (c + 0.5) / n - 0.5;
          if (f === 0) { o.position.set(t.x + u * t.w * 0.9, fl * 0.42, t.z + t.d / 2 + 0.01); o.rotation.set(0, 0, 0); }
          else { o.position.set(t.x + t.w / 2 + 0.01, fl * 0.42, t.z + u * t.d * 0.9); o.rotation.set(0, Math.PI / 2, 0); }
          o.updateMatrix();
          // Lights switch on building by building, left→right, with per-window jitter (like data loading).
          list.push({ m: o.matrix.clone(), on: r() < 0.04 ? -1 : 0.06 + t.order * 0.72 + r() * 0.12, warm: r() < 0.25 });
        }
      }
    }
    return list;
  }, [towers, mobile]);

  const edges = useMemo(() => {
    const pts: number[] = [];
    for (const t of towers) {
      const x0 = t.x - t.w / 2, x1 = t.x + t.w / 2, z0 = t.z - t.d / 2, z1 = t.z + t.d / 2, y1 = t.h;
      const c = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
      for (let i = 0; i < 4; i++) { const [a, b] = c[i], [e, f] = c[(i + 1) % 4]; pts.push(a, y1, b, e, y1, f, a, 0, b, a, y1, b); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3)); return g;
  }, [towers]);

  useEffect(() => {
    const o = new THREE.Object3D();
    towers.forEach((t, i) => { o.position.set(t.x, t.h / 2, t.z); o.scale.set(t.w, t.h, t.d); o.updateMatrix(); glassRef.current!.setMatrixAt(i, o.matrix); });
    glassRef.current!.instanceMatrix.needsUpdate = true;
    windows.forEach((w, i) => { winRef.current!.setMatrixAt(i, w.m); winRef.current!.setColorAt(i, WIN_OFF); });
    winRef.current!.instanceMatrix.needsUpdate = true;
    if (winRef.current!.instanceColor) winRef.current!.instanceColor.needsUpdate = true;
  }, [towers, windows]);

  const last = useRef(-1);
  const tmp = useMemo(() => new THREE.Color(), []);
  useFrame(() => {
    const p = progress.current;
    if (Math.abs(p - last.current) < 0.004) return;
    last.current = p;
    const mesh = winRef.current!;
    const boost = mobile ? 1 : 1.8; // HDR values above the bloom threshold: only lit windows bloom
    windows.forEach((w, i) => {
      const k = THREE.MathUtils.clamp((p - w.on) / 0.05, 0, 1);
      tmp.copy(WIN_OFF).lerp(w.warm ? WIN_WARM : WIN_ON, k).multiplyScalar(1 + (boost - 1) * k);
      mesh.setColorAt(i, tmp);
    });
    // a sparse handful lit at dusk
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  });

  return (
    <group>
      <instancedMesh ref={glassRef} args={[undefined, undefined, towers.length]}>
        <boxGeometry />
        {mobile
          ? <meshStandardMaterial color="#0f1a2c" roughness={0.25} metalness={0.7} envMapIntensity={0.6} />
          : <meshPhysicalMaterial color="#13223a" roughness={0.12} metalness={0.2} transmission={0.55} thickness={0.6} ior={1.4} iridescence={0.25} clearcoat={1} transparent opacity={0.92} />}
      </instancedMesh>
      <lineSegments geometry={edges}><lineBasicMaterial color="#22D3EE" transparent opacity={0.22} /></lineSegments>
      <instancedMesh ref={winRef} args={[undefined, undefined, windows.length]}>
        <planeGeometry args={[0.12, 0.2]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
    </group>
  );
}

function Particles({ count }: { count: number }) {
  const ref = useRef<THREE.Points>(null);
  const geo = useMemo(() => {
    const r = rng(SEED + 3), a = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) { a[i * 3] = (r() - 0.5) * 34; a[i * 3 + 1] = r() * 12; a[i * 3 + 2] = (r() - 0.5) * 20; }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(a, 3)); return g;
  }, [count]);
  useFrame((_, dt) => { if (ref.current) { ref.current.rotation.y += Math.min(dt, 0.05) * 0.01; ref.current.position.y = Math.sin(performance.now() / 9000) * 0.3; } });
  return <points ref={ref} geometry={geo}><pointsMaterial color="#7FE8F7" size={0.05} transparent opacity={0.55} depthWrite={false} /></points>;
}

const CAM_START = new THREE.Vector3(-2, 7.5, 24), LOOK_START = new THREE.Vector3(0, 3.5, 0);
const CAM_END = new THREE.Vector3(HERO_TOWER.x + 6.5, 5.2, HERO_TOWER.z + 11.5), LOOK_END = new THREE.Vector3(HERO_TOWER.x - 0.2, 4.4, HERO_TOWER.z);

function CameraRig({ progress, pointer }: { progress: MutableRefObject<number>; pointer: MutableRefObject<{ x: number; y: number }> }) {
  const eased = useRef(0), par = useRef({ x: 0, y: 0 });
  const pos = useMemo(() => new THREE.Vector3(), []), look = useMemo(() => new THREE.Vector3(), []);
  useFrame(({ camera }, delta) => {
    const dt = Math.min(delta, 0.05);
    eased.current += (progress.current - eased.current) * (1 - Math.exp(-6 * dt));
    par.current.x += (pointer.current.x - par.current.x) * (1 - Math.exp(-3 * dt));
    par.current.y += (pointer.current.y - par.current.y) * (1 - Math.exp(-3 * dt));
    const e = eased.current, s = e * e * (3 - 2 * e);
    pos.lerpVectors(CAM_START, CAM_END, s); look.lerpVectors(LOOK_START, LOOK_END, s);
    camera.position.copy(pos); camera.lookAt(look);
    camera.rotateY(-par.current.x * 0.035); camera.rotateX(par.current.y * 0.025); // ~2° damped parallax
  });
  return null;
}

function Ready({ onReady }: { onReady: () => void }) {
  const n = useRef(0);
  useFrame(() => { if (++n.current === 3) onReady(); });
  return null;
}

export default function GlassCity({ progress, mobile, active }: { progress: MutableRefObject<number>; mobile: boolean; active: boolean }) {
  const towers = useMemo(() => buildCity(mobile ? 26 : 64), [mobile]);
  const pointer = useRef({ x: 0, y: 0 });
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (mobile) return;
    const on = (e: PointerEvent) => { pointer.current = { x: e.clientX / window.innerWidth - 0.5, y: e.clientY / window.innerHeight - 0.5 }; };
    window.addEventListener("pointermove", on, { passive: true });
    return () => window.removeEventListener("pointermove", on);
  }, [mobile]);
  return (
    <div className="absolute inset-0 transition-opacity duration-700" style={{ opacity: ready ? 1 : 0 }} data-scene-ready={ready ? "" : undefined}>
      <Canvas frameloop={active ? "always" : "never"} dpr={[1, 1.75]} camera={{ fov: 42, near: 0.1, far: 300, position: CAM_START.toArray() }}
        gl={{ antialias: !mobile, powerPreference: "high-performance" }}>
        <fog attach="fog" args={["#1A2A3F", 18, 70]} />
        <Sky progress={progress} />
        <ambientLight intensity={0.35} color="#8fb3d9" />
        <directionalLight position={[-12, 10, -20]} intensity={1.1} color="#5fd4e6" />
        <directionalLight position={[10, 14, 12]} intensity={0.5} color="#9fb7d8" />
        <City towers={towers} progress={progress} mobile={mobile} />
        <mesh rotation-x={-Math.PI / 2} position={[0, 0, 0]}>
          <planeGeometry args={[140, 140]} />
          {mobile
            ? <meshStandardMaterial color="#070D18" roughness={0.35} metalness={0.6} />
            : <MeshReflectorMaterial resolution={512} mirror={0.55} blur={[300, 80]} mixBlur={1} mixStrength={2.2} roughness={0.85} depthScale={0.6} color="#070D18" metalness={0.5} />}
        </mesh>
        <Particles count={mobile ? 60 : 160} />
        <CameraRig progress={progress} pointer={pointer} />
        <Ready onReady={() => setReady(true)} />
        {!mobile && (
          <EffectComposer multisampling={0}>
            <Bloom mipmapBlur intensity={0.9} luminanceThreshold={1} luminanceSmoothing={0.15} />
            <Vignette offset={0.3} darkness={0.55} />
          </EffectComposer>
        )}
      </Canvas>
    </div>
  );
}

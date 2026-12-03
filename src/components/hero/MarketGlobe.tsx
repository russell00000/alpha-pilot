import { ComponentRef, MutableRefObject, useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { Environment, Lightformer, Line } from "@react-three/drei";
import * as THREE from "three";

const RADIUS = 1.72;
const CYAN = "#22D3EE";
const CYAN_LIGHT = "#67E8F9";

type Interaction = { x: number; y: number; scroll: number };
type InteractionRef = MutableRefObject<Interaction>;

type Hub = { name: string; lat: number; lon: number };

const HUBS: Hub[] = [
  { name: "New York", lat: 40.7128, lon: -74.006 },
  { name: "Toronto", lat: 43.6532, lon: -79.3832 },
  { name: "Sao Paulo", lat: -23.5505, lon: -46.6333 },
  { name: "London", lat: 51.5072, lon: -0.1276 },
  { name: "Frankfurt", lat: 50.1109, lon: 8.6821 },
  { name: "Zurich", lat: 47.3769, lon: 8.5417 },
  { name: "Johannesburg", lat: -26.2041, lon: 28.0473 },
  { name: "Mumbai", lat: 19.076, lon: 72.8777 },
  { name: "Singapore", lat: 1.3521, lon: 103.8198 },
  { name: "Hong Kong", lat: 22.3193, lon: 114.1694 },
  { name: "Shanghai", lat: 31.2304, lon: 121.4737 },
  { name: "Tokyo", lat: 35.6762, lon: 139.6503 },
  { name: "Sydney", lat: -33.8688, lon: 151.2093 },
];

const ARCS = [
  ["New York", "London"],
  ["London", "Johannesburg"],
  ["Frankfurt", "Mumbai"],
  ["Singapore", "Tokyo"],
  ["Tokyo", "Sydney"],
] as const;

function latLon(lat: number, lon: number, radius = RADIUS) {
  const phi = THREE.MathUtils.degToRad(90 - lat);
  const theta = THREE.MathUtils.degToRad(lon + 180);
  return new THREE.Vector3(
    -radius * Math.sin(phi) * Math.cos(theta),
    radius * Math.cos(phi),
    radius * Math.sin(phi) * Math.sin(theta),
  );
}

function GlobeGrid({ mobile }: { mobile: boolean }) {
  const geometry = useMemo(() => {
    const positions: number[] = [];
    const addSegment = (a: THREE.Vector3, b: THREE.Vector3) => {
      positions.push(a.x, a.y, a.z, b.x, b.y, b.z);
    };
    const gridRadius = RADIUS + 0.006;
    const longitudeSteps = mobile ? 12 : 18;
    const latitudeSteps = mobile ? 8 : 12;

    for (let lat = -75; lat <= 75; lat += 180 / latitudeSteps) {
      for (let segment = 0; segment < 72; segment += 1) {
        addSegment(
          latLon(lat, (segment / 72) * 360 - 180, gridRadius),
          latLon(lat, ((segment + 1) / 72) * 360 - 180, gridRadius),
        );
      }
    }
    for (let lon = -180; lon < 180; lon += 360 / longitudeSteps) {
      for (let segment = 0; segment < 48; segment += 1) {
        addSegment(
          latLon((segment / 48) * 180 - 90, lon, gridRadius),
          latLon(((segment + 1) / 48) * 180 - 90, lon, gridRadius),
        );
      }
    }
    const result = new THREE.BufferGeometry();
    result.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    return result;
  }, [mobile]);

  useEffect(() => () => geometry.dispose(), [geometry]);

  return (
    <lineSegments geometry={geometry}>
      <lineBasicMaterial
        color={CYAN}
        transparent
        opacity={mobile ? 0.1 : 0.14}
        depthWrite={false}
      />
    </lineSegments>
  );
}

function MarketHub({ hub, index, reducedMotion }: { hub: Hub; index: number; reducedMotion: boolean }) {
  const group = useRef<THREE.Group>(null);
  const halo = useRef<THREE.MeshBasicMaterial>(null);
  const position = useMemo(() => latLon(hub.lat, hub.lon, RADIUS + 0.025), [hub]);

  useFrame(({ clock }) => {
    if (reducedMotion || !group.current) return;
    const pulse = Math.sin(clock.elapsedTime * 1.35 + index * 0.73);
    group.current.scale.setScalar(1 + pulse * 0.12);
    if (halo.current) halo.current.opacity = 0.13 + (pulse + 1) * 0.045;
  });

  return (
    <group ref={group} position={position} name={hub.name}>
      <mesh>
        <sphereGeometry args={[0.026, 10, 8]} />
        <meshBasicMaterial color={CYAN_LIGHT} toneMapped={false} />
      </mesh>
      <mesh>
        <sphereGeometry args={[0.068, 10, 8]} />
        <meshBasicMaterial
          ref={halo}
          color={CYAN}
          transparent
          opacity={0.17}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
}

function MarketArc({ from, to, index, reducedMotion }: { from: Hub; to: Hub; index: number; reducedMotion: boolean }) {
  const line = useRef<ComponentRef<typeof Line>>(null);
  const points = useMemo(() => {
    const start = latLon(from.lat, from.lon, RADIUS + 0.04);
    const end = latLon(to.lat, to.lon, RADIUS + 0.04);
    const middle = start.clone().add(end).multiplyScalar(0.5).normalize();
    middle.multiplyScalar(RADIUS + 0.48 + start.distanceTo(end) * 0.12);
    return new THREE.QuadraticBezierCurve3(start, middle, end).getPoints(48);
  }, [from, to]);

  useFrame((_, delta) => {
    if (reducedMotion || !line.current?.material) return;
    line.current.material.dashOffset -= Math.min(delta, 0.05) * (0.11 + index * 0.008);
  });

  return (
    <Line
      ref={line}
      points={points}
      color={CYAN_LIGHT}
      lineWidth={0.65}
      transparent
      opacity={0.38}
      dashed
      dashSize={0.12}
      gapSize={0.075}
      depthWrite={false}
      toneMapped={false}
    />
  );
}

function GlobeScene({
  mobile,
  reducedMotion,
  interaction,
  onReady,
}: {
  mobile: boolean;
  reducedMotion: boolean;
  interaction: InteractionRef;
  onReady: () => void;
}) {
  const globe = useRef<THREE.Group>(null);
  const rotation = useRef(0.2);
  const announced = useRef(false);
  const hubMap = useMemo(() => new Map(HUBS.map((hub) => [hub.name, hub])), []);

  useFrame((_, delta) => {
    if (!announced.current) {
      announced.current = true;
      onReady();
    }
    if (!globe.current) return;

    if (reducedMotion) {
      globe.current.rotation.set(-0.09, 0.2, -0.025);
      globe.current.position.y = 0;
      return;
    }

    const dt = Math.min(delta, 0.05);
    const damping = 1 - Math.exp(-3.5 * dt);
    rotation.current += dt * 0.045;
    const pointer = interaction.current;
    globe.current.rotation.x = THREE.MathUtils.lerp(
      globe.current.rotation.x,
      -0.09 + pointer.y * 0.1 + pointer.scroll * 0.055,
      damping,
    );
    globe.current.rotation.y = rotation.current + pointer.x * 0.12;
    globe.current.rotation.z = THREE.MathUtils.lerp(
      globe.current.rotation.z,
      -0.025 - pointer.x * 0.035,
      damping,
    );
    globe.current.position.y = THREE.MathUtils.lerp(
      globe.current.position.y,
      -pointer.scroll * 0.1,
      damping,
    );
  });

  return (
    <>
      <ambientLight intensity={0.5} />
      <hemisphereLight args={["#7DD3FC", "#07101E", 0.65]} />
      <directionalLight position={[3, 2, 4]} intensity={2.1} color="#D9F7FF" />
      <pointLight position={[-3, 0.5, -2]} intensity={7} distance={11} color={CYAN} />
      <Environment resolution={64}>
        <Lightformer intensity={1.2} position={[0, 4, 2]} scale={[7, 7, 1]} color="#BCEEFF" />
        <Lightformer intensity={0.8} position={[-4, 0, 1]} rotation-y={Math.PI / 2} scale={[5, 2, 1]} color={CYAN} />
      </Environment>
      <group ref={globe} rotation={[-0.09, 0.2, -0.025]}>
        <mesh>
          <sphereGeometry args={[RADIUS, mobile ? 40 : 64, mobile ? 24 : 40]} />
          <meshStandardMaterial color="#0F1A2B" roughness={0.82} metalness={0.16} />
        </mesh>
        <mesh scale={1.018}>
          <sphereGeometry args={[RADIUS, mobile ? 32 : 48, mobile ? 20 : 32]} />
          <meshBasicMaterial
            color={CYAN}
            transparent
            opacity={0.025}
            side={THREE.BackSide}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
        <GlobeGrid mobile={mobile} />
        {HUBS.map((hub, index) => (
          <MarketHub key={hub.name} hub={hub} index={index} reducedMotion={reducedMotion} />
        ))}
        {!mobile && ARCS.map(([fromName, toName], index) => (
          <MarketArc
            key={`${fromName}-${toName}`}
            from={hubMap.get(fromName)!}
            to={hubMap.get(toName)!}
            index={index}
            reducedMotion={reducedMotion}
          />
        ))}
      </group>
    </>
  );
}

function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(() => typeof window !== "undefined" && window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [query]);
  return matches;
}

export default function MarketGlobe() {
  const container = useRef<HTMLDivElement>(null);
  const interaction = useRef<Interaction>({ x: 0, y: 0, scroll: 0 });
  const [visible, setVisible] = useState(true);
  const [ready, setReady] = useState(false);
  const mobile = useMediaQuery("(max-width: 767px)");
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");

  useEffect(() => {
    const node = container.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      ([entry]) => setVisible(entry.isIntersecting),
      { rootMargin: "80px", threshold: 0.01 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (reducedMotion) return;
    const onPointerMove = (event: PointerEvent) => {
      interaction.current.x = (event.clientX / window.innerWidth - 0.5) * 2;
      interaction.current.y = (event.clientY / window.innerHeight - 0.5) * 2;
    };
    const onScroll = () => {
      const height = container.current?.offsetHeight || window.innerHeight;
      interaction.current.scroll = THREE.MathUtils.clamp(window.scrollY / height, 0, 1);
    };
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("scroll", onScroll);
    };
  }, [reducedMotion]);

  return (
    <div
      ref={container}
      className="relative h-full min-h-[280px] w-full md:min-h-[430px]"
      data-scene-ready={ready ? "true" : undefined}
      aria-hidden="true"
    >
      <div
        className={`absolute inset-0 transition-opacity duration-300 ${ready ? "opacity-0" : "opacity-100"}`}
        style={{ background: "radial-gradient(circle at 50% 45%, hsl(var(--primary) / 0.09), transparent 62%)" }}
      />
      <Canvas
        className={`transition-opacity duration-300 ${ready ? "opacity-100" : "opacity-0"}`}
        camera={{ position: [0, 0, 5.7], fov: 40, near: 0.1, far: 50 }}
        dpr={mobile ? 1 : [1, 1.75]}
        frameloop={!visible ? "never" : reducedMotion ? "demand" : "always"}
        gl={{ antialias: !mobile, alpha: true, powerPreference: "high-performance" }}
        style={{ pointerEvents: "none" }}
      >
        <GlobeScene
          mobile={mobile}
          reducedMotion={reducedMotion}
          interaction={interaction}
          onReady={() => setReady(true)}
        />
      </Canvas>
    </div>
  );
}

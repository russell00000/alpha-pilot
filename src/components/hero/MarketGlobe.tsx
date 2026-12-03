import { useEffect, useMemo, useRef, useState } from "react";
import type { ComponentRef, MutableRefObject } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Environment, Lightformer, Line } from "@react-three/drei";
import * as THREE from "three";

const RADIUS = 1.72;
const CYAN = "#22D3EE";
const CYAN_LIGHT = "#67E8F9";
const LAND = "#5EEAD4";
const BASE_ROTATION = -Math.PI / 3;
const BASE_TILT = THREE.MathUtils.degToRad(-15);

type Interaction = { x: number; y: number; scroll: number };
type InteractionRef = MutableRefObject<Interaction>;
type Hub = { name: string; lat: number; lon: number };
type LandCoordinate = [number, number];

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
  ["London", "Frankfurt"],
  ["New York", "Tokyo"],
  ["Hong Kong", "Singapore"],
  ["Tokyo", "Sydney"],
  ["Mumbai", "London"],
  ["Sao Paulo", "New York"],
] as const;

let landPointsPromise: Promise<LandCoordinate[]> | null = null;

function loadLandPoints() {
  if (!landPointsPromise) {
    landPointsPromise = fetch("/textures/land-points.json")
      .then((response) => {
        if (!response.ok) throw new Error("Land point data unavailable");
        return response.json() as Promise<{ points: LandCoordinate[] }>;
      })
      .then((payload) => payload.points);
  }
  return landPointsPromise;
}

function latLon(lat: number, lon: number, radius = RADIUS) {
  const phi = THREE.MathUtils.degToRad(90 - lat);
  const theta = THREE.MathUtils.degToRad(lon + 180);
  return new THREE.Vector3(
    -radius * Math.sin(phi) * Math.cos(theta),
    radius * Math.cos(phi),
    radius * Math.sin(phi) * Math.sin(theta),
  );
}

function GlobeGrid() {
  const geometry = useMemo(() => {
    const positions: number[] = [];
    const addSegment = (a: THREE.Vector3, b: THREE.Vector3) => {
      positions.push(a.x, a.y, a.z, b.x, b.y, b.z);
    };
    const gridRadius = RADIUS + 0.007;
    for (let lat = -60; lat <= 60; lat += 30) {
      for (let segment = 0; segment < 60; segment += 1) {
        addSegment(
          latLon(lat, (segment / 60) * 360 - 180, gridRadius),
          latLon(lat, ((segment + 1) / 60) * 360 - 180, gridRadius),
        );
      }
    }
    for (let lon = -180; lon < 180; lon += 30) {
      for (let segment = 0; segment < 40; segment += 1) {
        addSegment(
          latLon((segment / 40) * 180 - 90, lon, gridRadius),
          latLon(((segment + 1) / 40) * 180 - 90, lon, gridRadius),
        );
      }
    }
    const result = new THREE.BufferGeometry();
    result.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    return result;
  }, []);

  useEffect(() => () => geometry.dispose(), [geometry]);

  return (
    <lineSegments geometry={geometry}>
      <lineBasicMaterial color={CYAN} transparent opacity={0.04} depthWrite={false} />
    </lineSegments>
  );
}

const landVertexShader = `
  attribute float aSize;
  uniform float uPixelRatio;
  void main() {
    vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uPixelRatio;
    gl_Position = projectionMatrix * viewPosition;
  }
`;

const landFragmentShader = `
  uniform vec3 uColor;
  uniform float uOpacity;
  void main() {
    float distanceToCenter = distance(gl_PointCoord, vec2(0.5));
    if (distanceToCenter > 0.5) discard;
    float softness = 1.0 - smoothstep(0.2, 0.5, distanceToCenter);
    gl_FragColor = vec4(uColor, softness * uOpacity);
    #include <colorspace_fragment>
  }
`;

function LandPoints({ mobile, onLoaded }: { mobile: boolean; onLoaded: () => void }) {
  const [coordinates, setCoordinates] = useState<LandCoordinate[] | null>(null);
  const dpr = useThree((state) => state.viewport.dpr);
  const loadedCallback = useRef(onLoaded);
  loadedCallback.current = onLoaded;

  useEffect(() => {
    let active = true;
    loadLandPoints()
      .then((points) => {
        if (!active) return;
        setCoordinates(points);
        loadedCallback.current();
      })
      .catch(() => {
        if (active) loadedCallback.current();
      });
    return () => { active = false; };
  }, []);

  const geometry = useMemo(() => {
    if (!coordinates) return null;
    const count = Math.min(mobile ? 2500 : 8000, coordinates.length);
    const positions = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const hubPositions = HUBS.map((hub) => latLon(hub.lat, hub.lon, 1).normalize());
    for (let index = 0; index < count; index += 1) {
      const [lat, lon] = coordinates[index];
      const point = latLon(lat, lon, RADIUS + 0.014);
      positions[index * 3] = point.x;
      positions[index * 3 + 1] = point.y;
      positions[index * 3 + 2] = point.z;
      const direction = point.clone().normalize();
      const nearHub = hubPositions.some((hub) => direction.distanceToSquared(hub) < 0.075);
      sizes[index] = (mobile ? 1.45 : 1.65) * (nearHub ? 1.5 : 1);
    }
    const result = new THREE.BufferGeometry();
    result.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    result.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
    return result;
  }, [coordinates, mobile]);

  const uniforms = useMemo(() => ({
    uColor: { value: new THREE.Color(LAND) },
    uOpacity: { value: 0.48 },
    uPixelRatio: { value: 1 },
  }), []);

  useEffect(() => {
    uniforms.uPixelRatio.value = dpr;
  }, [dpr, uniforms]);

  useEffect(() => () => geometry?.dispose(), [geometry]);

  if (!geometry) return null;
  return (
    <points geometry={geometry} renderOrder={2}>
      <shaderMaterial
        vertexShader={landVertexShader}
        fragmentShader={landFragmentShader}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        toneMapped={false}
      />
    </points>
  );
}

function Atmosphere() {
  const uniforms = useMemo(() => ({ uColor: { value: new THREE.Color(CYAN) } }), []);
  return (
    <mesh scale={1.1} renderOrder={3}>
      <sphereGeometry args={[RADIUS, 64, 40]} />
      <shaderMaterial
        uniforms={uniforms}
        vertexShader={`
          varying vec3 vNormal;
          varying vec3 vViewDirection;
          void main() {
            vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
            vNormal = normalize(normalMatrix * normal);
            vViewDirection = normalize(-viewPosition.xyz);
            gl_Position = projectionMatrix * viewPosition;
          }
        `}
        fragmentShader={`
          uniform vec3 uColor;
          varying vec3 vNormal;
          varying vec3 vViewDirection;
          void main() {
            float facing = abs(dot(normalize(vNormal), normalize(vViewDirection)));
            float rim = pow(clamp(1.0 - facing, 0.0, 1.0), 3.4);
            gl_FragColor = vec4(uColor, rim * 0.24);
            #include <colorspace_fragment>
          }
        `}
        transparent
        side={THREE.BackSide}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        toneMapped={false}
      />
    </mesh>
  );
}

function Starfield({ mobile }: { mobile: boolean }) {
  const geometry = useMemo(() => {
    let seed = 417;
    const random = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    const count = mobile ? 80 : 220;
    const positions = new Float32Array(count * 3);
    for (let index = 0; index < count; index += 1) {
      positions[index * 3] = (random() - 0.5) * 9;
      positions[index * 3 + 1] = (random() - 0.5) * 6;
      positions[index * 3 + 2] = -1.8 - random() * 3;
    }
    const result = new THREE.BufferGeometry();
    result.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    return result;
  }, [mobile]);

  useEffect(() => () => geometry.dispose(), [geometry]);

  return (
    <points geometry={geometry}>
      <pointsMaterial color="#8B95A7" size={0.012} transparent opacity={0.22} depthWrite={false} />
    </points>
  );
}

function MarketHub({ hub, index, reducedMotion }: { hub: Hub; index: number; reducedMotion: boolean }) {
  const group = useRef<THREE.Group>(null);
  const halo = useRef<THREE.SpriteMaterial>(null);
  const position = useMemo(() => latLon(hub.lat, hub.lon, RADIUS + 0.035), [hub]);
  const haloTexture = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const context = canvas.getContext("2d")!;
    const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, "rgba(34,211,238,0.9)");
    gradient.addColorStop(0.2, "rgba(34,211,238,0.45)");
    gradient.addColorStop(1, "rgba(34,211,238,0)");
    context.fillStyle = gradient;
    context.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(canvas);
  }, []);

  useEffect(() => () => haloTexture.dispose(), [haloTexture]);

  useFrame(({ clock }) => {
    if (reducedMotion || !group.current) return;
    const pulse = Math.sin(clock.elapsedTime * 1.35 + index * 0.73);
    group.current.scale.setScalar(1 + pulse * 0.08);
    if (halo.current) halo.current.opacity = 0.45 + (pulse + 1) * 0.1;
  });

  return (
    <group ref={group} position={position} name={hub.name}>
      <mesh renderOrder={4}>
        <sphereGeometry args={[0.032, 12, 10]} />
        <meshBasicMaterial color={CYAN_LIGHT} toneMapped={false} />
      </mesh>
      <sprite scale={[0.22, 0.22, 1]} renderOrder={3}>
        <spriteMaterial
          ref={halo}
          map={haloTexture}
          transparent
          opacity={0.55}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
        />
      </sprite>
    </group>
  );
}

function greatCirclePoints(from: Hub, to: Hub) {
  const start = latLon(from.lat, from.lon, 1).normalize();
  const end = latLon(to.lat, to.lon, 1).normalize();
  const angle = Math.acos(THREE.MathUtils.clamp(start.dot(end), -1, 1));
  const sinAngle = Math.sin(angle);
  const height = 0.26 + angle * 0.22;
  return Array.from({ length: 65 }, (_, index) => {
    const t = index / 64;
    const direction = start.clone().multiplyScalar(Math.sin((1 - t) * angle) / sinAngle)
      .add(end.clone().multiplyScalar(Math.sin(t * angle) / sinAngle));
    return direction.multiplyScalar(RADIUS + 0.045 + Math.sin(Math.PI * t) * height);
  });
}

function MarketArc({ from, to, index, reducedMotion }: { from: Hub; to: Hub; index: number; reducedMotion: boolean }) {
  const line = useRef<ComponentRef<typeof Line>>(null);
  const pulse = useRef<THREE.Group>(null);
  const points = useMemo(() => greatCirclePoints(from, to), [from, to]);

  useFrame(({ clock }) => {
    if (!pulse.current) return;
    const progress = reducedMotion ? 0.35 + index * 0.06 : (clock.elapsedTime * 0.105 + index * 0.137) % 1;
    const point = points[Math.min(points.length - 1, Math.floor(progress * (points.length - 1)))];
    pulse.current.position.copy(point);
  });

  return (
    <>
      <Line
        ref={line}
        points={points}
        color={CYAN_LIGHT}
        lineWidth={0.55}
        transparent
        opacity={0.2}
        depthWrite={false}
        toneMapped={false}
      />
      <group ref={pulse}>
        <mesh>
          <sphereGeometry args={[0.026, 10, 8]} />
          <meshBasicMaterial color={CYAN_LIGHT} toneMapped={false} />
        </mesh>
        <mesh>
          <sphereGeometry args={[0.065, 10, 8]} />
          <meshBasicMaterial color={CYAN} transparent opacity={0.18} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
        </mesh>
      </group>
    </>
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
  const rotation = useRef(BASE_ROTATION);
  const announced = useRef(false);
  const [landReady, setLandReady] = useState(false);
  const hubMap = useMemo(() => new Map(HUBS.map((hub) => [hub.name, hub])), []);

  useFrame((_, delta) => {
    if (landReady && !announced.current) {
      announced.current = true;
      onReady();
    }
    if (!globe.current) return;

    if (reducedMotion) {
      globe.current.rotation.set(BASE_TILT, BASE_ROTATION, -0.035);
      globe.current.position.y = 0;
      return;
    }

    const dt = Math.min(delta, 0.05);
    const damping = 1 - Math.exp(-3.5 * dt);
    rotation.current += dt * 0.04;
    const pointer = interaction.current;
    globe.current.rotation.x = THREE.MathUtils.lerp(
      globe.current.rotation.x,
      BASE_TILT + pointer.y * 0.085 + pointer.scroll * 0.05,
      damping,
    );
    globe.current.rotation.y = rotation.current + pointer.x * 0.1;
    globe.current.rotation.z = THREE.MathUtils.lerp(
      globe.current.rotation.z,
      -0.035 - pointer.x * 0.03,
      damping,
    );
    globe.current.position.y = THREE.MathUtils.lerp(globe.current.position.y, -pointer.scroll * 0.1, damping);
  });

  return (
    <>
      <ambientLight intensity={0.35} />
      <hemisphereLight args={["#7DD3FC", "#07101E", 0.5]} />
      <directionalLight position={[3, 2, 4]} intensity={2.2} color="#D9F7FF" />
      <pointLight position={[-3, 0.5, -2]} intensity={6} distance={11} color={CYAN} />
      <Environment resolution={64}>
        <Lightformer intensity={1.1} position={[0, 4, 2]} scale={[7, 7, 1]} color="#BCEEFF" />
        <Lightformer intensity={0.7} position={[-4, 0, 1]} rotation-y={Math.PI / 2} scale={[5, 2, 1]} color={CYAN} />
      </Environment>
      <Starfield mobile={mobile} />
      <group ref={globe} rotation={[BASE_TILT, BASE_ROTATION, -0.035]}>
        <mesh>
          <sphereGeometry args={[RADIUS, mobile ? 40 : 64, mobile ? 24 : 40]} />
          <meshStandardMaterial color="#0F1A2B" roughness={0.86} metalness={0.12} />
        </mesh>
        <GlobeGrid />
        <LandPoints mobile={mobile} onLoaded={() => setLandReady(true)} />
        <Atmosphere />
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
        className="absolute inset-0"
        style={{ background: "radial-gradient(circle at 50% 45%, hsl(var(--primary) / 0.08), transparent 62%)" }}
      />
      <div
        className={`absolute inset-0 transition-opacity duration-300 ${ready ? "opacity-0" : "opacity-100"}`}
        style={{ background: "radial-gradient(circle at 50% 45%, hsl(var(--primary) / 0.09), transparent 62%)" }}
      />
      <Canvas
        className={`transition-opacity duration-300 ${ready ? "opacity-100" : "opacity-0"}`}
        camera={{ position: [0, 0, mobile ? 5.8 : 5.35], fov: 40, near: 0.1, far: 50 }}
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

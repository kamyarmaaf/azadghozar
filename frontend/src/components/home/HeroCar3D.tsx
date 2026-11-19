'use client';

import { Component, useEffect, useRef, type ReactNode } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { heroSlides, type HeroCarConfig } from '@/components/home/heroSlides';

const MOTION_DURATION_SECONDS = 1.9;
const SLIDE_SECONDS = 3;
const TRAVEL_DISTANCE = 7.2;
const TURN_RADIANS = THREE.MathUtils.degToRad(65);
const FRONT_ANGLE = -Math.atan2(9, 2);
const SWEEP_RATE = (2 * TURN_RADIANS) / (SLIDE_SECONDS + MOTION_DURATION_SECONDS);

export interface Hero3DTransition {
  token: number;
  targetIndex: number;
  direction: 1 | -1;
}

interface HeroCar3DProps {
  initialIndex: number;
  paused: boolean;
  transition: Hero3DTransition | null;
  onMidpoint: (index: number) => void;
  onComplete: () => void;
  onReady: () => void;
  onError: () => void;
}

function isPaintMaterial(name: string, config: HeroCarConfig) {
  if (config.id === 'obsidian-executive') return /^sw222_paint/.test(name);
  if (config.id === 'graphite-luxury-coupe') return name === 'paint';
  if (config.id === 'pearl-premium-suv') return /^rrghost_paint/.test(name);
  return name === 'car_paint';
}

function prepareModel(source: THREE.Group, config: HeroCarConfig) {
  const disposableMaterials: THREE.Material[] = [];

  source.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    object.castShadow = true;
    object.receiveShadow = true;

    const styleMaterial = (sourceMaterial: THREE.Material) => {
      const material = sourceMaterial.clone();
      const name = material.name.toLocaleLowerCase('en-US');

      if (material instanceof THREE.MeshStandardMaterial) {
        if (isPaintMaterial(name, config)) {
          material.color.set(config.color);
          material.metalness = 0.58;
          material.roughness = 0.18;
          material.envMapIntensity = 1.2;
          if (material instanceof THREE.MeshPhysicalMaterial) {
            material.clearcoat = 1;
            material.clearcoatRoughness = 0.075;
          }
        } else if (/chrome|silver|mirror/.test(name) && !name.includes('black')) {
          material.metalness = 1;
          material.roughness = 0.18;
          material.envMapIntensity = 1.25;
        } else if (/glass|window/.test(name) && !/red|light|hd[l]?/.test(name)) {
          material.color.set('#647886');
          material.map = null;
          material.alphaMap = null;
          material.transparent = true;
          material.opacity = 0.6;
          material.depthWrite = false;
          material.metalness = 0.15;
          material.roughness = 0.08;
          material.envMapIntensity = 1.5;
        } else {
          material.envMapIntensity = 0.9;
          if (/leather|alcantara/.test(name)) {
            material.color.set('#30251e');
            material.metalness = 0;
            material.roughness = 0.75;
          }
        }
      }

      material.needsUpdate = true;
      disposableMaterials.push(material);
      return material;
    };

    object.material = Array.isArray(object.material)
      ? object.material.map(styleMaterial)
      : styleMaterial(object.material);
  });

  const oriented = new THREE.Group();
  oriented.add(source);
  oriented.updateMatrixWorld(true);
  let bounds = new THREE.Box3().setFromObject(oriented);
  let size = bounds.getSize(new THREE.Vector3());

  if (size.y > Math.max(size.x, size.z) * 1.2) oriented.rotation.x = -Math.PI / 2;
  oriented.updateMatrixWorld(true);
  bounds = new THREE.Box3().setFromObject(oriented);
  size = bounds.getSize(new THREE.Vector3());
  if (size.z > size.x * 1.2) oriented.rotation.y = Math.PI / 2;

  oriented.updateMatrixWorld(true);
  bounds = new THREE.Box3().setFromObject(oriented);
  size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  oriented.position.sub(center);
  oriented.position.y += size.y / 2;

  const wrapper = new THREE.Group();
  wrapper.add(oriented);
  wrapper.scale.setScalar(5.7 / Math.max(size.x, size.z));
  wrapper.rotation.y = FRONT_ANGLE - TURN_RADIANS;
  return { wrapper, disposableMaterials };
}

function setSceneEnvironment(scene: THREE.Scene, texture: THREE.Texture | null) {
  scene.environment = texture;
  scene.environmentIntensity = 0.85;
}

function HeroScene({ initialIndex, paused, transition, onMidpoint, onComplete, onReady, onError }: HeroCar3DProps) {
  const { camera, gl, invalidate, scene } = useThree();
  const models = useRef<Array<THREE.Group | null>>([]);
  const materials = useRef<THREE.Material[]>([]);
  const initialIndexAtMount = useRef(initialIndex);
  const activeIndex = useRef(initialIndex);
  const angle = useRef(FRONT_ANGLE - TURN_RADIANS);
  const handledToken = useRef(0);
  const callbacks = useRef({ onMidpoint, onComplete, onReady, onError });
  const animation = useRef<{
    startedAt: number;
    targetIndex: number;
    outgoing: THREE.Group;
    incoming: THREE.Group;
    outgoingStartAngle: number;
    swapped: boolean;
  } | null>(null);

  useEffect(() => {
    callbacks.current = { onMidpoint, onComplete, onReady, onError };
  }, [onComplete, onError, onMidpoint, onReady]);

  useEffect(() => {
    camera.position.set(2, 2.6, 9);
    camera.lookAt(0, 0.65, 0);
    camera.updateProjectionMatrix();

    invalidate();
  }, [camera, invalidate]);

  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const room = new RoomEnvironment();
    const roomTexture = pmrem.fromScene(room, 0.04).texture;
    let hdrTexture: THREE.Texture | null = null;
    let cancelled = false;

    setSceneEnvironment(scene, roomTexture);
    room.dispose();
    invalidate();

    new RGBELoader().load(
      '/images/hero-light-3d/assets/studio.hdr',
      (hdr) => {
        if (cancelled) {
          hdr.dispose();
          return;
        }
        hdrTexture = pmrem.fromEquirectangular(hdr).texture;
        hdr.dispose();
        setSceneEnvironment(scene, hdrTexture);
        invalidate();
      },
      undefined,
      () => {
        // The neutral room environment is the intentional resilient fallback.
      },
    );

    return () => {
      cancelled = true;
      if (scene.environment === roomTexture || scene.environment === hdrTexture) {
        setSceneEnvironment(scene, null);
      }
      roomTexture.dispose();
      hdrTexture?.dispose();
      pmrem.dispose();
    };
  }, [gl, invalidate, scene]);

  useEffect(() => {
    let cancelled = false;
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

    const loadModels = async () => {
      try {
        for (let index = 0; index < heroSlides.length; index += 1) {
          const slide = heroSlides[index];
          const gltf = await loader.loadAsync(slide.car.modelPath);
          if (cancelled) return;
          const prepared = prepareModel(gltf.scene, slide.car);
          prepared.wrapper.visible = index === initialIndexAtMount.current;
          models.current[index] = prepared.wrapper;
          materials.current.push(...prepared.disposableMaterials);
          scene.add(prepared.wrapper);
          invalidate();
        }
        if (!cancelled) {
          callbacks.current.onReady();
        }
      } catch (error) {
        console.error('Hero 3D model loading failed:', error);
        if (!cancelled) callbacks.current.onError();
      }
    };

    void loadModels();
    return () => {
      cancelled = true;
      models.current.forEach((model) => {
        if (model) scene.remove(model);
      });
      materials.current.forEach((material) => material.dispose());
      models.current = [];
      materials.current = [];
    };
  }, [invalidate, scene]);

  useEffect(() => {
    if (animation.current) return;
    activeIndex.current = initialIndex;
    models.current.forEach((model, index) => {
      if (!model) return;
      model.visible = index === initialIndex;
      model.position.x = 0;
    });
    const current = models.current[initialIndex];
    if (current) current.rotation.y = angle.current;
    invalidate();
  }, [initialIndex, invalidate]);

  useEffect(() => {
    if (!transition || transition.token === handledToken.current) return;
    const outgoing = models.current[activeIndex.current];
    const incoming = models.current[transition.targetIndex];
    if (!outgoing || !incoming) return;

    handledToken.current = transition.token;
    incoming.visible = true;
    incoming.position.x = -TRAVEL_DISTANCE;
    incoming.rotation.y = FRONT_ANGLE - TURN_RADIANS;
    animation.current = {
      startedAt: performance.now(),
      targetIndex: transition.targetIndex,
      outgoing,
      incoming,
      outgoingStartAngle: outgoing.rotation.y,
      swapped: false,
    };
    invalidate();
  }, [invalidate, transition]);

  useFrame((_, delta) => {
    const currentAnimation = animation.current;
    if (!currentAnimation) {
      const currentModel = models.current[activeIndex.current];
      if (currentModel && !paused) {
        angle.current = Math.min(
          angle.current + SWEEP_RATE * Math.min(delta, 0.08),
          FRONT_ANGLE + TURN_RADIANS - SWEEP_RATE * MOTION_DURATION_SECONDS,
        );
        currentModel.rotation.y = angle.current;
        invalidate();
      }
      return;
    }

    const progress = Math.min(
      (performance.now() - currentAnimation.startedAt) / (MOTION_DURATION_SECONDS * 1000),
      1,
    );
    const movement = progress ** 3 * (progress * (progress * 6 - 15) + 10);
    const rotationTravel = SWEEP_RATE * MOTION_DURATION_SECONDS * progress;
    currentAnimation.outgoing.position.x = TRAVEL_DISTANCE * movement;
    currentAnimation.outgoing.rotation.y = currentAnimation.outgoingStartAngle + rotationTravel;
    currentAnimation.incoming.position.x = -TRAVEL_DISTANCE * (1 - movement);
    currentAnimation.incoming.rotation.y = FRONT_ANGLE - TURN_RADIANS + rotationTravel;

    if (!currentAnimation.swapped && progress > 0.46) {
      currentAnimation.swapped = true;
      activeIndex.current = currentAnimation.targetIndex;
      callbacks.current.onMidpoint(currentAnimation.targetIndex);
    }

    if (progress === 1) {
      currentAnimation.outgoing.visible = false;
      currentAnimation.outgoing.position.x = 0;
      currentAnimation.outgoing.rotation.y = FRONT_ANGLE - TURN_RADIANS;
      angle.current = currentAnimation.incoming.rotation.y;
      animation.current = null;
      callbacks.current.onComplete();
    }
    invalidate();
  });

  return null;
}

function ContextLossGuard({ onError }: { onError: () => void }) {
  const { gl } = useThree();
  useEffect(() => {
    const canvas = gl.domElement;
    const handleContextLoss = (event: Event) => {
      event.preventDefault();
      console.error('Hero 3D WebGL context lost');
      onError();
    };
    canvas.addEventListener('webglcontextlost', handleContextLoss);
    return () => canvas.removeEventListener('webglcontextlost', handleContextLoss);
  }, [gl, onError]);
  return null;
}

class HeroCanvasErrorBoundary extends Component<{ children: ReactNode; onError: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error) {
    console.error('Hero 3D scene failed:', error);
    this.props.onError();
  }
  render() { return this.state.failed ? null : this.props.children; }
}

export default function HeroCar3D(props: HeroCar3DProps) {
  return (
    <HeroCanvasErrorBoundary onError={props.onError}>
      <Canvas
        frameloop="demand"
        dpr={[1, 1.65]}
        camera={{ fov: 34, near: 0.1, far: 100, position: [2, 2.6, 9] }}
        gl={{ alpha: true, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: false }}
        onCreated={({ gl }) => {
          gl.setClearColor(0xffffff, 0);
          gl.outputColorSpace = THREE.SRGBColorSpace;
          gl.toneMapping = THREE.ACESFilmicToneMapping;
          gl.toneMappingExposure = 0.95;
        }}
      >
        <ContextLossGuard onError={props.onError} />
        <hemisphereLight args={[0xdbe7ff, 0x745139, 0.55]} />
        <directionalLight position={[3, 7, 5]} intensity={1.6} color={0xffeddd} />
        <directionalLight position={[-5, 3, -4]} intensity={0.8} color={0xc8d9ff} />
        <HeroScene {...props} />
        <OrbitControls makeDefault target={[0, 0.65, 0]} enablePan={false} enableZoom={false} minPolarAngle={0.6} maxPolarAngle={Math.PI / 2 - 0.04} enableDamping dampingFactor={0.065} />
      </Canvas>
    </HeroCanvasErrorBoundary>
  );
}

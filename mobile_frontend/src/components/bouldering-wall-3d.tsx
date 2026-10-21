import { GLView, type ExpoWebGLRenderingContext } from 'expo-gl';
import React, { useEffect, useRef, useState } from 'react';
import {
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import * as THREE from 'three';

import { BrandColors, Fonts } from '@/constants/theme';
import type { ClimbRoute } from '@/types';

export interface WallPlacementPoint {
  wall_x: number;
  wall_y: number;
  wall_section: 'Left Slab' | 'Overhang' | 'Right Slab';
}

interface BoulderingWall3DProps {
  routes: ClimbRoute[];
  selectedRouteId: number | null;
  onSelectRoute: (routeId: number) => void;
  adminPlacementMode: boolean;
  pendingPlacement: WallPlacementPoint | null;
  onWallTapForAdmin: (point: WallPlacementPoint) => void;
  resolveHoldColor: (colorName: string) => string;
  isDark: boolean;
}

const WALL_MIN_X = -4.8;
const WALL_MAX_X = 4.8;
const WALL_WIDTH = WALL_MAX_X - WALL_MIN_X;

/**
 * Given a normalized wall_x in [0, 1] and wall_y in [0, 1],
 * returns the 3D surface position (x, y, z), surface normal, and section name
 * matching the Venture Out Bouldering Wall profile (Left Slab -> Middle Overhang -> Right Slab).
 */
export function getWallSurfacePoint(
  normX: number,
  normY: number
): {
  x: number;
  y: number;
  z: number;
  section: 'Left Slab' | 'Overhang' | 'Right Slab';
} {
  const clampedX = Math.max(0.04, Math.min(0.96, normX));
  const clampedY = Math.max(0.12, Math.min(0.88, normY));
  const x = WALL_MIN_X + clampedX * WALL_WIDTH;

  // Section 1: Left Slab (x from -4.8 to -1.9, normX ~ 0.0 to 0.30)
  if (x <= -1.9) {
    const tX = (x - WALL_MIN_X) / (-1.9 - WALL_MIN_X); // 0 at far left, 1 at dihedral corner
    const maxHeight = 2.65 + tX * 0.4; // rises from 2.65 to 3.05
    const y = 0.25 + clampedY * (maxHeight - 0.35);
    // Slight slab recline back as y increases
    const baseZ = -0.35 - tX * 0.1;
    const z = baseZ - (y / maxHeight) * 0.22 + 0.08;
    return { x, y, z, section: 'Left Slab' };
  }

  // Section 2: Middle Overhang (x from -1.9 to +2.45, normX ~ 0.30 to 0.76)
  if (x <= 2.45) {
    const prowX = 0.6;
    let prowFactor = 0;
    if (x <= prowX) {
      prowFactor = (x - -1.9) / (prowX - -1.9); // 0 at left corner -> 1 at apex prow
    } else {
      prowFactor = 1 - (x - prowX) / (2.45 - prowX); // 1 at apex prow -> 0 at right slab seam
    }
    const maxHeight = 3.05 + prowFactor * 0.72; // peaks at 3.77 at the overhang apex
    const y = 0.25 + clampedY * (maxHeight - 0.35);
    const heightRatio = y / maxHeight;

    // Overhang juts out forward (+Z) as height increases and towards the central prow
    const baseZ = -0.45 + prowFactor * 0.55;
    const overhangOut = prowFactor * (0.45 + heightRatio * 0.62);
    const z = baseZ + overhangOut + 0.1;
    return { x, y, z, section: 'Overhang' };
  }

  // Section 3: Right Slab (x from +2.45 to +4.8, normX ~ 0.76 to 1.0)
  const tRight = (x - 2.45) / (WALL_MAX_X - 2.45);
  const maxHeight = 2.95 - tRight * 0.15;
  const y = 0.25 + clampedY * (maxHeight - 0.35);
  const baseZ = -0.45 + tRight * 0.45;
  const z = baseZ - (y / maxHeight) * 0.16 + 0.08;
  return { x, y, z, section: 'Right Slab' };
}

/**
 * Helper to create a custom 3D triangle mesh from a list of 3D vertices and a color.
 */
function createFacetMesh(
  vertices: number[],
  colorHex: string,
  sectionName: 'Left Slab' | 'Overhang' | 'Right Slab'
): THREE.Mesh {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.computeVertexNormals();

  // Use MeshLambertMaterial instead of MeshStandardMaterial so Three.js r180+ does not
  // allocate a HalfFloat (RG16F) DFG_LUT DataTexture (which is unsupported on expo-gl).
  const material = new THREE.MeshLambertMaterial({
    color: new THREE.Color(colorHex),
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.userData = { isWallPanel: true, section: sectionName };
  return mesh;
}

/**
 * Builds the Venture Out 3D Bouldering Wall (Left Slab, Middle Faceted Overhang, Right Slab, and Crash Pads)
 * modeled directly after boulderingwall.jpeg.
 */
function buildVentureOutWallGroup(): {
  wallGroup: THREE.Group;
  wallPanelMeshes: THREE.Mesh[];
} {
  const wallGroup = new THREE.Group();
  const wallPanelMeshes: THREE.Mesh[] = [];

  const addFacet = (
    pts: [number, number, number][],
    colorHex: string,
    section: 'Left Slab' | 'Overhang' | 'Right Slab'
  ) => {
    const flat: number[] = [];
    for (const p of pts) {
      flat.push(p[0], p[1], p[2]);
    }
    const mesh = createFacetMesh(flat, colorHex, section);
    wallGroup.add(mesh);
    wallPanelMeshes.push(mesh);

    // Subtle architectural seam outline
    const edges = new THREE.EdgesGeometry(mesh.geometry, 12);
    const lineMat = new THREE.LineBasicMaterial({
      color: 0x3a2e28,
      transparent: true,
      opacity: 0.32,
    });
    const line = new THREE.LineSegments(edges, lineMat);
    wallGroup.add(line);
  };

  // =========================================================
  // 1. LEFT SLAB (Flat/reclined slab on left with Maroon, Orange, and Birch bands)
  // =========================================================
  const L_x0 = -4.8;
  const L_x1 = -1.9;
  // Corners at base, maroon top, orange top, and slab roof
  const L_bot0: [number, number, number] = [L_x0, 0.0, -0.32];
  const L_bot1: [number, number, number] = [L_x1, 0.0, -0.45];
  const L_mar0: [number, number, number] = [L_x0, 1.02, -0.4];
  const L_mar1: [number, number, number] = [L_x1, 0.68, -0.5];
  const L_org0: [number, number, number] = [L_x0, 1.48, -0.44];
  const L_org1: [number, number, number] = [L_x1, 1.08, -0.53];
  const L_top0: [number, number, number] = [L_x0, 2.68, -0.54];
  const L_top1: [number, number, number] = [L_x1, 3.05, -0.64];

  // Maroon base band
  addFacet([L_bot0, L_bot1, L_mar1, L_bot0, L_mar1, L_mar0], '#861F41', 'Left Slab');
  // Orange middle band
  addFacet([L_mar0, L_mar1, L_org1, L_mar0, L_org1, L_org0], '#E5751F', 'Left Slab');
  // Birch upper slab
  addFacet([L_org0, L_org1, L_top1, L_org0, L_top1, L_top0], '#D8B58E', 'Left Slab');

  // =========================================================
  // 2. MIDDLE OVERHANG (Juts out forward into a faceted prow)
  // =========================================================
  // Key 3D vertices of the faceted overhang from boulderingwall.jpeg
  const M_leftBot: [number, number, number] = [-1.9, 0.0, -0.45];
  const M_midBot: [number, number, number] = [0.2, 0.0, 0.08];
  const M_rightBot: [number, number, number] = [2.45, 0.0, -0.45];

  // Dihedral left transition strip
  const M_leftMid: [number, number, number] = [-1.55, 0.72, 0.12];
  const M_leftUpper: [number, number, number] = [-1.35, 2.15, 0.42];
  const M_leftTop: [number, number, number] = [-1.2, 3.35, 0.25];

  // Central overhang prow vertices (jutting out in +Z)
  const M_marTopLeft: [number, number, number] = [-1.55, 0.72, 0.12];
  const M_orgTopLeft: [number, number, number] = [-1.48, 0.98, 0.24];
  const M_prowMid: [number, number, number] = [0.58, 2.02, 0.98];
  const M_prowApex: [number, number, number] = [0.68, 3.78, 1.08];
  const M_creamLeft: [number, number, number] = [-0.45, 2.08, 0.68];
  const M_creamTop: [number, number, number] = [0.28, 3.62, 0.88];

  // Right overhang facet vertices
  const M_rightUpper: [number, number, number] = [2.45, 2.55, -0.35];
  const M_rightTop: [number, number, number] = [2.45, 2.95, -0.42];
  const M_redBandLowLeft: [number, number, number] = [0.64, 3.35, 1.02];

  // Left dihedral transition facets
  addFacet([L_bot1, M_leftMid, L_mar1, L_mar1, M_leftMid, L_org1], '#B8916A', 'Overhang');
  addFacet(
    [L_org1, M_leftMid, M_leftUpper, L_org1, M_leftUpper, L_top1, L_top1, M_leftUpper, M_leftTop],
    '#C49B72',
    'Overhang'
  );

  // Maroon base wedge under the overhang
  addFacet([M_leftBot, M_rightBot, M_marTopLeft], '#861F41', 'Overhang');
  // Orange diagonal stripe under the overhang
  addFacet([M_marTopLeft, M_rightBot, M_orgTopLeft], '#E5751F', 'Overhang');

  // Main lower-center overhanging plywood face
  addFacet(
    [
      M_orgTopLeft,
      M_rightBot,
      M_prowMid,
      M_orgTopLeft,
      M_prowMid,
      M_creamLeft,
      M_orgTopLeft,
      M_creamLeft,
      M_leftUpper,
    ],
    '#D5B086',
    'Overhang'
  );

  // Upper-left birch facet of overhang
  addFacet(
    [M_leftUpper, M_creamLeft, M_creamTop, M_leftUpper, M_creamTop, M_leftTop],
    '#DEC09A',
    'Overhang'
  );

  // Signature light cream/white triangle facet in the upper overhang
  addFacet([M_creamLeft, M_prowMid, M_creamTop], '#F2ECE1', 'Overhang');

  // Orange/Crimson apex triangle at the highest peak of the overhang
  addFacet([M_creamTop, M_prowMid, M_prowApex], '#E5751F', 'Overhang');

  // Right overhanging plywood face (sloping back toward Right Slab)
  addFacet(
    [M_prowMid, M_rightBot, M_rightUpper, M_prowMid, M_rightUpper, M_redBandLowLeft],
    '#CFA77B',
    'Overhang'
  );

  // Bold Crimson/Maroon top border band on the right overhang roof edge
  addFacet(
    [M_redBandLowLeft, M_rightUpper, M_rightTop, M_redBandLowLeft, M_rightTop, M_prowApex],
    '#9E1B32',
    'Overhang'
  );

  // =========================================================
  // 3. RIGHT SLAB (Light cream flat wall on the right)
  // =========================================================
  const R_x1 = 4.8;
  const R_bot1: [number, number, number] = [R_x1, 0.0, 0.05];
  const R_top1: [number, number, number] = [R_x1, 2.8, -0.12];

  addFacet(
    [M_rightBot, R_bot1, R_top1, M_rightBot, R_top1, M_rightTop],
    '#EAE3D5',
    'Right Slab'
  );

  // =========================================================
  // 4. DARK CHARCOAL GYM CRASH PADS (Floor Mat)
  // =========================================================
  const matGeo = new THREE.BoxGeometry(10.4, 0.18, 3.4);
  const matMaterial = new THREE.MeshLambertMaterial({
    color: 0x232528,
  });
  const matMesh = new THREE.Mesh(matGeo, matMaterial);
  matMesh.position.set(0, -0.09, 0.65);
  wallGroup.add(matMesh);

  const matEdges = new THREE.EdgesGeometry(matGeo);
  const matLine = new THREE.LineSegments(
    matEdges,
    new THREE.LineBasicMaterial({ color: 0x3b3e42 })
  );
  matLine.position.copy(matMesh.position);
  wallGroup.add(matLine);

  return { wallGroup, wallPanelMeshes };
}

export function BoulderingWall3D({
  routes,
  selectedRouteId,
  onSelectRoute,
  adminPlacementMode,
  pendingPlacement,
  onWallTapForAdmin,
  resolveHoldColor,
  isDark,
}: BoulderingWall3DProps) {
  const [viewportSize, setViewportSize] = useState({ width: 320, height: 230 });
  const [cameraAngles, setCameraAngles] = useState({ yaw: 0, pitch: 0.06 });

  const webCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Mutable refs accessed inside Three.js render loop & raycaster
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const wallPivotRef = useRef<THREE.Group | null>(null);
  const climbsGroupRef = useRef<THREE.Group | null>(null);
  const wallPanelMeshesRef = useRef<THREE.Mesh[]>([]);
  const climbHitMeshesRef = useRef<THREE.Object3D[]>([]);

  const routesRef = useRef(routes);
  routesRef.current = routes;
  const selectedRouteIdRef = useRef(selectedRouteId);
  selectedRouteIdRef.current = selectedRouteId;
  const adminModeRef = useRef(adminPlacementMode);
  adminModeRef.current = adminPlacementMode;
  const pendingPlacementRef = useRef(pendingPlacement);
  pendingPlacementRef.current = pendingPlacement;

  const yawRef = useRef(0);
  const pitchRef = useRef(0.06);
  const dragStartYawRef = useRef(0);
  const dragStartPitchRef = useRef(0.06);
  const viewportSizeRef = useRef(viewportSize);
  viewportSizeRef.current = viewportSize;

  // Rebuild 3D climb holds & base markers whenever routes, selection, or pending admin point changes
  const syncClimbMarkersInScene = () => {
    const climbsGroup = climbsGroupRef.current;
    if (!climbsGroup) return;

    while (climbsGroup.children.length > 0) {
      const child = climbsGroup.children[0];
      climbsGroup.remove(child);
    }
    climbHitMeshesRef.current = [];

    const activeRoutes = routesRef.current;
    const total = activeRoutes.length;

    activeRoutes.forEach((route, idx) => {
      const normX =
        typeof route.wall_x === 'number' && !Number.isNaN(route.wall_x)
          ? route.wall_x
          : total === 1
            ? 0.5
            : 0.14 + (idx / Math.max(1, total - 1)) * 0.72;
      const normY =
        typeof route.wall_y === 'number' && !Number.isNaN(route.wall_y) ? route.wall_y : 0.58;

      const isSelected = route.route_id === selectedRouteIdRef.current;
      const colorHex = resolveHoldColor(route.color);
      const threeColor = new THREE.Color(colorHex);

      // Create 4 ascending holds along the wall surface for this climb
      const holdSteps = [0.22, 0.42, 0.62, Math.max(0.75, normY)];
      const holdPoints: THREE.Vector3[] = [];

      holdSteps.forEach((stepY, stepIdx) => {
        const lateralJitter = (stepIdx % 2 === 0 ? -1 : 1) * 0.014;
        const surf = getWallSurfacePoint(normX + lateralJitter, stepY);
        const pos = new THREE.Vector3(surf.x, surf.y, surf.z + 0.06);
        holdPoints.push(pos);

        const holdRadius = isSelected ? 0.15 : 0.105;
        const holdGeo = new THREE.DodecahedronGeometry(holdRadius, 0);
        const holdMat = new THREE.MeshPhongMaterial({
          color: threeColor,
          emissive: threeColor,
          emissiveIntensity: isSelected ? 0.45 : 0.15,
          shininess: 35,
        });
        const holdMesh = new THREE.Mesh(holdGeo, holdMat);
        holdMesh.position.copy(pos);
        holdMesh.userData = { routeId: route.route_id };
        climbsGroup.add(holdMesh);
        climbHitMeshesRef.current.push(holdMesh);
      });

      // Connect holds with a subtle route line when selected
      if (isSelected && holdPoints.length > 1) {
        const lineGeo = new THREE.BufferGeometry().setFromPoints(holdPoints);
        const lineMat = new THREE.LineBasicMaterial({
          color: threeColor,
          linewidth: 2,
        });
        const routeLine = new THREE.Line(lineGeo, lineMat);
        climbsGroup.add(routeLine);
      }

      // Base indicator disc on the crash mat at the bottom of the climb
      const baseSurf = getWallSurfacePoint(normX, 0.14);
      const puckGeo = new THREE.CylinderGeometry(
        isSelected ? 0.22 : 0.15,
        isSelected ? 0.22 : 0.15,
        0.06,
        20
      );
      const puckMat = new THREE.MeshPhongMaterial({
        color: threeColor,
        emissive: threeColor,
        emissiveIntensity: isSelected ? 0.55 : 0.2,
        shininess: 40,
      });
      const puckMesh = new THREE.Mesh(puckGeo, puckMat);
      puckMesh.position.set(baseSurf.x, 0.04, baseSurf.z + 0.32);
      puckMesh.userData = { routeId: route.route_id };
      climbsGroup.add(puckMesh);
      climbHitMeshesRef.current.push(puckMesh);
    });

    // If Admin clicked a spot on the wall, render a pulsing target beacon at that 3D spot
    if (pendingPlacementRef.current) {
      const pt = pendingPlacementRef.current;
      const surf = getWallSurfacePoint(pt.wall_x, pt.wall_y);
      const ringGeo = new THREE.TorusGeometry(0.22, 0.045, 12, 24);
      const ringMat = new THREE.MeshPhongMaterial({
        color: 0xffffff,
        emissive: new THREE.Color(BrandColors.orange),
        emissiveIntensity: 0.85,
      });
      const ringMesh = new THREE.Mesh(ringGeo, ringMat);
      ringMesh.position.set(surf.x, surf.y, surf.z + 0.09);
      climbsGroup.add(ringMesh);
    }
  };

  useEffect(() => {
    syncClimbMarkersInScene();
  });

  // Handle tap raycasting on the 3D viewport (for Admin click-to-place OR climber tap-to-select)
  const handleViewportTap = (localX: number, localY: number) => {
    const camera = cameraRef.current;
    const wallPivot = wallPivotRef.current;
    if (!camera || !wallPivot) return;

    const { width, height } = viewportSizeRef.current;
    if (width <= 0 || height <= 0) return;

    const ndc = new THREE.Vector2(
      (localX / width) * 2 - 1,
      -(localY / height) * 2 + 1
    );

    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(ndc, camera);

    // 1. If in Admin placement mode, raycast against the 3D wall panels to get exact wall_x, wall_y, and section
    if (adminModeRef.current) {
      const wallHits = raycaster.intersectObjects(wallPanelMeshesRef.current, false);
      if (wallHits.length > 0) {
        const hit = wallHits[0];
        const localPoint = wallPivot.worldToLocal(hit.point.clone());
        const normX = Math.max(
          0.04,
          Math.min(0.96, (localPoint.x - WALL_MIN_X) / WALL_WIDTH)
        );
        const normY = Math.max(0.15, Math.min(0.88, localPoint.y / 3.4));
        const section =
          (hit.object.userData?.section as 'Left Slab' | 'Overhang' | 'Right Slab') ??
          getWallSurfacePoint(normX, normY).section;

        onWallTapForAdmin({
          wall_x: Number(normX.toFixed(3)),
          wall_y: Number(normY.toFixed(3)),
          wall_section: section,
        });
        return;
      }
    }

    // 2. Otherwise, check if user tapped a 3D climb hold or base puck
    const climbHits = raycaster.intersectObjects(climbHitMeshesRef.current, false);
    if (climbHits.length > 0) {
      const routeId = climbHits[0].object.userData?.routeId;
      if (typeof routeId === 'number') {
        onSelectRoute(routeId);
      }
    }
  };

  // PanResponder for smooth 3D drag-to-rotate + tap detection
  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        dragStartYawRef.current = yawRef.current;
        dragStartPitchRef.current = pitchRef.current;
      },
      onPanResponderMove: (_evt, gestureState) => {
        const nextYaw = Math.max(
          -0.68,
          Math.min(0.68, dragStartYawRef.current + gestureState.dx * 0.0075)
        );
        const nextPitch = Math.max(
          -0.18,
          Math.min(0.42, dragStartPitchRef.current + gestureState.dy * 0.005)
        );
        yawRef.current = nextYaw;
        pitchRef.current = nextPitch;
        if (wallPivotRef.current) {
          wallPivotRef.current.rotation.y = nextYaw;
          wallPivotRef.current.rotation.x = nextPitch;
        }
      },
      onPanResponderRelease: (evt, gestureState) => {
        const movedDistance = Math.hypot(gestureState.dx, gestureState.dy);
        if (movedDistance < 6) {
          const { locationX, locationY } = evt.nativeEvent;
          handleViewportTap(locationX, locationY);
        } else {
          setCameraAngles({ yaw: yawRef.current, pitch: pitchRef.current });
        }
      },
    })
  ).current;

  const setupThreeScene = (renderer: THREE.WebGLRenderer, width: number, height: number) => {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(isDark ? '#120F10' : '#1E1A1B');
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(42, width / Math.max(1, height), 0.1, 100);
    camera.position.set(0, 1.75, 7.6);
    camera.lookAt(0, 1.55, 0);
    cameraRef.current = camera;

    // Studio gym lighting to highlight the overhang facets and slab angles
    const ambientLight = new THREE.AmbientLight(0xfff8f0, 0.78);
    scene.add(ambientLight);

    const keyLight = new THREE.DirectionalLight(0xffffff, 0.95);
    keyLight.position.set(3.5, 6.5, 6.0);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xffd8b8, 0.4);
    fillLight.position.set(-5.0, 3.0, 4.0);
    scene.add(fillLight);

    const wallPivot = new THREE.Group();
    wallPivot.rotation.y = yawRef.current;
    wallPivot.rotation.x = pitchRef.current;
    scene.add(wallPivot);
    wallPivotRef.current = wallPivot;

    const { wallGroup, wallPanelMeshes } = buildVentureOutWallGroup();
    wallPivot.add(wallGroup);
    wallPanelMeshesRef.current = wallPanelMeshes;

    const climbsGroup = new THREE.Group();
    wallPivot.add(climbsGroup);
    climbsGroupRef.current = climbsGroup;

    syncClimbMarkersInScene();
    renderer.render(scene, camera);
  };

  // Web <canvas> initialization & animation loop
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const canvas = webCanvasRef.current;
    if (!canvas) return;

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.setPixelRatio(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
    renderer.setSize(viewportSize.width, viewportSize.height, false);

    setupThreeScene(renderer, viewportSize.width, viewportSize.height);

    let animId = 0;
    const animate = () => {
      animId = requestAnimationFrame(animate);
      if (sceneRef.current && cameraRef.current) {
        renderer.render(sceneRef.current, cameraRef.current);
      }
    };
    animate();

    return () => {
      cancelAnimationFrame(animId);
      renderer.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDark]);

  // Update Web camera aspect on resize
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const camera = cameraRef.current;
    if (camera && viewportSize.width > 0 && viewportSize.height > 0) {
      camera.aspect = viewportSize.width / viewportSize.height;
      camera.updateProjectionMatrix();
    }
  }, [viewportSize.width, viewportSize.height]);

  // Native iOS / Android Expo GL context handler
  const handleContextCreate = (gl: ExpoWebGLRenderingContext) => {
    // In expo-gl SDK 57, WebGL2RenderingContext inherits from WebGLRenderingContext,
    // which causes Three.js r163+ (`context instanceof WebGLRenderingContext`) to mistake
    // the WebGL2 context for WebGL1. Temporarily hide global WebGLRenderingContext during
    // renderer construction so Three.js treats `gl` as the WebGL2 context it actually is.
    const g = globalThis as Record<string, unknown>;
    const savedWebGL1 = g.WebGLRenderingContext;

    if (typeof gl.getContextAttributes !== 'function' || !gl.getContextAttributes()) {
      gl.getContextAttributes = () => ({
        alpha: true,
        depth: true,
        stencil: true,
        antialias: true,
        premultipliedAlpha: true,
        preserveDrawingBuffer: false,
      });
    }

    let renderer: THREE.WebGLRenderer;
    try {
      g.WebGLRenderingContext = undefined;
      renderer = new THREE.WebGLRenderer({
        canvas: {
          width: gl.drawingBufferWidth,
          height: gl.drawingBufferHeight,
          style: {},
          addEventListener: () => {},
          removeEventListener: () => {},
          clientHeight: gl.drawingBufferHeight,
          setAttribute: () => {},
        } as unknown as HTMLCanvasElement,
        context: gl as unknown as WebGL2RenderingContext,
        antialias: true,
      });
    } finally {
      if (savedWebGL1 !== undefined) {
        g.WebGLRenderingContext = savedWebGL1;
      }
    }

    renderer.setSize(gl.drawingBufferWidth, gl.drawingBufferHeight);

    setupThreeScene(renderer, gl.drawingBufferWidth, gl.drawingBufferHeight);

    const renderLoop = () => {
      requestAnimationFrame(renderLoop);
      if (sceneRef.current && cameraRef.current) {
        renderer.render(sceneRef.current, cameraRef.current);
      }
      gl.endFrameEXP();
    };
    renderLoop();
  };

  const handleLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width > 0 && height > 0) {
      setViewportSize({ width: Math.round(width), height: Math.round(height) });
    }
  };

  const resetCameraView = () => {
    yawRef.current = 0;
    pitchRef.current = 0.06;
    if (wallPivotRef.current) {
      wallPivotRef.current.rotation.y = 0;
      wallPivotRef.current.rotation.x = 0.06;
    }
    setCameraAngles({ yaw: 0, pitch: 0.06 });
  };

  const selectedRoute = routes.find((r) => r.route_id === selectedRouteId) ?? null;

  return (
    <View style={styles.wrapper}>
      {/* Top caption & camera controls */}
      <View style={styles.topCaptionRow}>
        <Text style={styles.captionText}>
          {adminPlacementMode
            ? 'ADMIN MODE · Tap anywhere on the 3D wall to place a climb'
            : '3D Venture Out Wall (three.js) · drag to rotate'}
        </Text>
        {(Math.abs(cameraAngles.yaw) > 0.04 || Math.abs(cameraAngles.pitch - 0.06) > 0.04) && (
          <Pressable onPress={resetCameraView} style={styles.resetViewChip}>
            <Text style={styles.resetViewText}>Reset 3D View</Text>
          </Pressable>
        )}
      </View>

      {/* 3D Interactive Wall Viewport */}
      <View
        onLayout={handleLayout}
        {...panResponder.panHandlers}
        style={[
          styles.glViewport,
          adminPlacementMode && {
            borderColor: BrandColors.orange,
            borderWidth: 2,
          },
        ]}>
        {Platform.OS === 'web' ? (
          <canvas
            ref={webCanvasRef}
            width={viewportSize.width}
            height={viewportSize.height}
            style={{ width: '100%', height: '100%', display: 'block', cursor: 'grab' }}
          />
        ) : (
          <GLView style={styles.nativeGl} onContextCreate={handleContextCreate} />
        )}

        {/* Section labels overlay (Left Slab · Overhang · Right Slab) */}
        <View style={styles.wallSectionLabels} pointerEvents="none">
          <Text style={styles.wallSectionTag}>LEFT SLAB</Text>
          <Text style={[styles.wallSectionTag, styles.wallSectionTagCenter]}>
            OVERHANG PROW
          </Text>
          <Text style={styles.wallSectionTag}>RIGHT SLAB</Text>
        </View>

        {/* Active climb HUD pill inside top-left of 3D window */}
        {selectedRoute && !adminPlacementMode && (
          <View style={styles.selectedHudPill} pointerEvents="none">
            <View
              style={[
                styles.selectedHudDot,
                { backgroundColor: resolveHoldColor(selectedRoute.color) },
              ]}
            />
            <Text style={styles.selectedHudText}>
              #{selectedRoute.route_id} · {selectedRoute.color.toUpperCase()} (
              {selectedRoute.wall_section ??
                getWallSurfacePoint(selectedRoute.wall_x ?? 0.5, selectedRoute.wall_y ?? 0.5)
                  .section}
              )
            </Text>
          </View>
        )}
      </View>

      {/* Bottom of the Wall: Small colored circles of active climbs from left to right */}
      <View style={styles.baseCirclesBar}>
        <View style={styles.baseBarHeaderRow}>
          <Text style={styles.baseBarLabel}>
            ACTIVE CLIMB CIRCLES (LEFT → RIGHT ON WALL)
          </Text>
          <Text style={styles.baseBarCount}>{routes.length} active</Text>
        </View>

        {routes.length > 0 ? (
          <View style={styles.circlesTrack}>
            {routes.map((route) => {
              const isSelected = route.route_id === selectedRouteId;
              const holdColor = resolveHoldColor(route.color);
              return (
                <Pressable
                  key={route.route_id}
                  onPress={() => onSelectRoute(route.route_id)}
                  style={styles.circleItem}>
                  <View
                    style={[
                      styles.colorCircleOuter,
                      isSelected && {
                        borderColor: '#FFFFFF',
                        transform: [{ scale: 1.16 }],
                        shadowColor: holdColor,
                        shadowOpacity: 0.7,
                        shadowRadius: 6,
                      },
                    ]}>
                    <View
                      style={[
                        styles.colorCircleInner,
                        { backgroundColor: holdColor },
                      ]}
                    />
                  </View>
                  <Text
                    style={[
                      styles.circleRouteLabel,
                      isSelected && styles.circleRouteLabelActive,
                    ]}>
                    #{route.route_id}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ) : (
          <Text style={styles.emptyCirclesText}>No active climbs for this filter.</Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    gap: 10,
  },
  topCaptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  captionText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#6E635F',
    flex: 1,
  },
  resetViewChip: {
    backgroundColor: BrandColors.maroonMuted,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 6,
  },
  resetViewText: {
    fontSize: 11,
    fontWeight: '700',
    color: BrandColors.maroon,
  },
  glViewport: {
    height: 235,
    width: '100%',
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#1B1617',
    borderWidth: 1.5,
    borderColor: '#352B2C',
    position: 'relative',
  },
  nativeGl: {
    flex: 1,
  },
  wallSectionLabels: {
    position: 'absolute',
    bottom: 8,
    left: 12,
    right: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  wallSectionTag: {
    fontFamily: Fonts.mono,
    fontSize: 9,
    fontWeight: '700',
    letterSpacing: 1,
    color: 'rgba(255, 255, 255, 0.55)',
    backgroundColor: 'rgba(0, 0, 0, 0.38)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  wallSectionTagCenter: {
    color: '#FFD8B8',
  },
  selectedHudPill: {
    position: 'absolute',
    top: 10,
    left: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(20, 16, 17, 0.84)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
  },
  selectedHudDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  selectedHudText: {
    color: '#F7F3EF',
    fontSize: 11,
    fontWeight: '700',
  },
  baseCirclesBar: {
    backgroundColor: '#201C1D',
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    gap: 8,
  },
  baseBarHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  baseBarLabel: {
    fontFamily: Fonts.mono,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.9,
    color: '#B8ABA6',
  },
  baseBarCount: {
    fontFamily: Fonts.mono,
    fontSize: 10,
    fontWeight: '700',
    color: BrandColors.orange,
  },
  circlesTrack: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingVertical: 4,
    flexWrap: 'wrap',
    gap: 10,
  },
  circleItem: {
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 4,
  },
  colorCircleOuter: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 2.5,
    borderColor: 'rgba(255,255,255,0.22)',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#141112',
  },
  colorCircleInner: {
    width: 20,
    height: 20,
    borderRadius: 10,
  },
  circleRouteLabel: {
    fontFamily: Fonts.mono,
    fontSize: 10,
    fontWeight: '600',
    color: '#A39691',
  },
  circleRouteLabelActive: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
  emptyCirclesText: {
    fontSize: 12,
    color: '#A39691',
    textAlign: 'center',
    paddingVertical: 4,
  },
});

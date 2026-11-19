import { GLView, type ExpoWebGLRenderingContext } from 'expo-gl';
import { requireOptionalNativeModule } from 'expo-modules-core';
import React, { useEffect, useRef, useState } from 'react';
import {
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  Vibration,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import * as THREE from 'three';

interface ExpoHapticsNativeModule {
  selectionAsync?: () => Promise<void>;
  impactAsync?: (style: 'light' | 'medium' | 'heavy' | 'soft' | 'rigid') => Promise<void>;
}

const ExpoHaptics =
  Platform.OS !== 'web'
    ? requireOptionalNativeModule<ExpoHapticsNativeModule>('ExpoHaptics')
    : null;

import { BrandColors, Fonts } from '@/constants/theme';
import { useResponsive } from '@/hooks/use-responsive';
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

type Vec3Tuple = [number, number, number];
type WallSectionName = 'Left Slab' | 'Overhang' | 'Right Slab';

interface WallFacetDef {
  pts: Vec3Tuple[];
  colorHex: string;
  section: WallSectionName;
}

// =========================================================
// Exact 3D Vertex & Facet Definitions for Venture Out Wall
// =========================================================
const L_x0 = -4.8;
const L_x1 = -1.9;
const L_bot0: Vec3Tuple = [L_x0, 0.0, -0.32];
const L_bot1: Vec3Tuple = [L_x1, 0.0, -0.45];
const L_mar0: Vec3Tuple = [L_x0, 1.02, -0.4];
const L_mar1: Vec3Tuple = [L_x1, 0.68, -0.5];
const L_org0: Vec3Tuple = [L_x0, 1.48, -0.44];
const L_org1: Vec3Tuple = [L_x1, 1.08, -0.53];
const L_top0: Vec3Tuple = [L_x0, 2.68, -0.54];
const L_top1: Vec3Tuple = [L_x1, 3.05, -0.64];

const M_leftBot: Vec3Tuple = [-1.9, 0.0, -0.45];
const M_rightBot: Vec3Tuple = [2.45, 0.0, -0.45];
const M_leftMid: Vec3Tuple = [-1.55, 0.72, 0.12];

// 4 coplanar corners of the flat rectangular top component of the overhang
const M_leftUpper: Vec3Tuple = [-1.35, 2.15, 0.48];
const M_prowMid: Vec3Tuple = [0.6, 2.15, 0.98];
const M_prowApex: Vec3Tuple = [0.6, 3.45, 0.98];
const M_leftTop: Vec3Tuple = [-1.35, 3.45, 0.48];

// Lower overhang stripe vertices
const M_marTopLeft: Vec3Tuple = [-1.55, 0.72, 0.12];
const M_orgTopLeft: Vec3Tuple = [-1.48, 0.98, 0.24];

// Right overhang facet vertices (mirroring the bottom-left Maroon/Orange design at the top-right)
const M_marStartLeft: Vec3Tuple = [0.6, 3.18, 0.98];
const M_rectOrgTopLeft: Vec3Tuple = [0.054, 3.45, 0.84];
const M_rightTop: Vec3Tuple = [2.45, 2.95, -0.42];
const M_rightOrgBot: Vec3Tuple = [2.45, 2.58, -0.424];
const M_rightMarBot: Vec3Tuple = [2.45, 2.18, -0.428];

const R_x1 = 4.8;
const R_bot1: Vec3Tuple = [R_x1, 0.0, 0.05];
const R_marBot1: Vec3Tuple = [R_x1, 1.72, 0.068];
const R_orgBot1: Vec3Tuple = [R_x1, 2.28, 0.074];
const R_top1: Vec3Tuple = [R_x1, 2.8, 0.08];

const WALL_FACETS: WallFacetDef[] = [
  // 1. LEFT SLAB
  { pts: [L_bot0, L_bot1, L_mar1, L_bot0, L_mar1, L_mar0], colorHex: '#861F41', section: 'Left Slab' },
  { pts: [L_mar0, L_mar1, L_org1, L_mar0, L_org1, L_org0], colorHex: '#E5751F', section: 'Left Slab' },
  { pts: [L_org0, L_org1, L_top1, L_org0, L_top1, L_top0], colorHex: '#D8B58E', section: 'Left Slab' },

  // 2. MIDDLE OVERHANG
  { pts: [L_bot1, M_leftMid, L_mar1, L_mar1, M_leftMid, L_org1], colorHex: '#B8916A', section: 'Overhang' },
  {
    pts: [L_org1, M_leftMid, M_leftUpper, L_org1, M_leftUpper, L_top1, L_top1, M_leftUpper, M_leftTop],
    colorHex: '#C49B72',
    section: 'Overhang',
  },
  { pts: [M_leftBot, M_rightBot, M_marTopLeft], colorHex: '#861F41', section: 'Overhang' },
  { pts: [M_marTopLeft, M_rightBot, M_orgTopLeft], colorHex: '#E5751F', section: 'Overhang' },
  {
    pts: [M_orgTopLeft, M_rightBot, M_prowMid, M_orgTopLeft, M_prowMid, M_leftUpper],
    colorHex: '#D5B086',
    section: 'Overhang',
  },
  {
    pts: [
      M_leftUpper,
      M_prowMid,
      M_marStartLeft,
      M_leftUpper,
      M_marStartLeft,
      M_rectOrgTopLeft,
      M_leftUpper,
      M_rectOrgTopLeft,
      M_leftTop,
    ],
    colorHex: '#DEC09A',
    section: 'Overhang',
  },
  { pts: [M_rectOrgTopLeft, M_marStartLeft, M_prowApex], colorHex: '#E5751F', section: 'Overhang' },
  {
    pts: [M_prowMid, M_rightBot, M_rightMarBot, M_prowMid, M_rightMarBot, M_marStartLeft],
    colorHex: '#CFA77B',
    section: 'Overhang',
  },
  {
    pts: [M_prowApex, M_marStartLeft, M_rightMarBot, M_prowApex, M_rightMarBot, M_rightOrgBot],
    colorHex: '#E5751F',
    section: 'Overhang',
  },
  { pts: [M_prowApex, M_rightOrgBot, M_rightTop], colorHex: '#861F41', section: 'Overhang' },

  // 3. RIGHT SLAB
  {
    pts: [M_rightBot, R_bot1, R_marBot1, M_rightBot, R_marBot1, M_rightMarBot],
    colorHex: '#D8B58E',
    section: 'Right Slab',
  },
  {
    pts: [M_rightMarBot, R_marBot1, R_orgBot1, M_rightMarBot, R_orgBot1, M_rightOrgBot],
    colorHex: '#E5751F',
    section: 'Right Slab',
  },
  {
    pts: [M_rightOrgBot, R_orgBot1, R_top1, M_rightOrgBot, R_top1, M_rightTop],
    colorHex: '#861F41',
    section: 'Right Slab',
  },
];

function getWallMaxHeightAtX(x: number): number {
  if (x <= -1.9) {
    const t = Math.max(0, Math.min(1, (x - -4.8) / (-1.9 - -4.8)));
    return 2.68 + t * (3.05 - 2.68);
  }
  if (x < -1.35) {
    const t = (x - -1.9) / (-1.35 - -1.9);
    return 3.05 + t * (3.45 - 3.05);
  }
  if (x <= 0.6) {
    return 3.45;
  }
  if (x <= 2.45) {
    const t = (x - 0.6) / (2.45 - 0.6);
    return 3.45 + t * (2.95 - 3.45);
  }
  const t = Math.max(0, Math.min(1, (x - 2.45) / (4.8 - 2.45)));
  return 2.95 + t * (2.8 - 2.95);
}

/**
 * Given a normalized wall_x in [0, 1] and wall_y in [0, 1],
 * returns the exact 3D surface position (x, y, z), outward normal (nx, ny, nz), and section name
 * by evaluating the exact 3D triangle facets of the Venture Out Bouldering Wall.
 */
export function getWallSurfacePoint(
  normX: number,
  normY: number
): {
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  section: WallSectionName;
} {
  const clampedX = Math.max(0.03, Math.min(0.97, normX));
  const clampedY = Math.max(0.1, Math.min(0.92, normY));
  const x = WALL_MIN_X + clampedX * WALL_WIDTH;
  const maxHeight = getWallMaxHeightAtX(x);
  const y = 0.22 + clampedY * (maxHeight - 0.34);

  let bestScore = Infinity;
  let bestZ = 0;
  let bestNormal: Vec3Tuple = [0, 0, 1];
  let bestSection: WallSectionName = x <= -1.9 ? 'Left Slab' : x <= 2.45 ? 'Overhang' : 'Right Slab';

  for (const facet of WALL_FACETS) {
    const pts = facet.pts;
    for (let i = 0; i + 2 < pts.length; i += 3) {
      const A = pts[i];
      const B = pts[i + 1];
      const C = pts[i + 2];

      const denom = (B[1] - C[1]) * (A[0] - C[0]) + (C[0] - B[0]) * (A[1] - C[1]);
      if (Math.abs(denom) < 1e-6) continue;

      const u = ((B[1] - C[1]) * (x - C[0]) + (C[0] - B[0]) * (y - C[1])) / denom;
      const v = ((C[1] - A[1]) * (x - C[0]) + (A[0] - C[0]) * (y - C[1])) / denom;
      const w = 1 - u - v;

      // Measure how far outside the 2D triangle (x, y) is (0 if inside the triangle)
      const outsidePenalty =
        Math.max(0, -u) + Math.max(0, -v) + Math.max(0, -w);

      if (outsidePenalty < bestScore) {
        bestScore = outsidePenalty;
        const uc = Math.max(0, Math.min(1, u));
        const vc = Math.max(0, Math.min(1 - uc, v));
        const wc = 1 - uc - vc;
        bestZ = uc * A[2] + vc * B[2] + wc * C[2];
        bestSection = facet.section;

        // Compute outward normal (pointing toward +Z camera)
        const ux = B[0] - A[0];
        const uy = B[1] - A[1];
        const uz = B[2] - A[2];
        const vx = C[0] - A[0];
        const vy = C[1] - A[1];
        const vz = C[2] - A[2];
        let nx = uy * vz - uz * vy;
        let ny = uz * vx - ux * vz;
        let nz = ux * vy - uy * vx;
        const len = Math.hypot(nx, ny, nz) || 1;
        nx /= len;
        ny /= len;
        nz /= len;
        if (nz < 0) {
          nx = -nx;
          ny = -ny;
          nz = -nz;
        }
        bestNormal = [nx, ny, nz];

        if (outsidePenalty === 0) break;
      }
    }
    if (bestScore === 0) break;
  }

  return {
    x,
    y,
    z: bestZ,
    nx: bestNormal[0],
    ny: bestNormal[1],
    nz: bestNormal[2],
    section: bestSection,
  };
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

  for (const facet of WALL_FACETS) {
    addFacet(facet.pts, facet.colorHex, facet.section);
  }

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

const MIN_ZOOM = 0.85;
const MAX_ZOOM = 4.0;
// Base camera Z = 9.5 (7.6 / 0.8) so the former 0.8x view is now the default 1.0x view
const BASE_CAMERA_Z = 9.5;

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
  const { isCompact, isShort } = useResponsive();
  const glHeight = isShort ? 200 : isCompact ? 215 : 235;

  const [viewportSize, setViewportSize] = useState({ width: 320, height: glHeight });
  const [cameraAngles, setCameraAngles] = useState({ yaw: 0, pitch: 0.06 });
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [dragMode, setDragMode] = useState<'rotate' | 'pan'>('rotate');

  const webCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const webRendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const nativeRendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const nativeAnimIdRef = useRef<number | null>(null);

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
  const zoomRef = useRef(1);
  const panXRef = useRef(0);
  const panYRef = useRef(0);
  const dragStartPanXRef = useRef(0);
  const dragStartPanYRef = useRef(0);
  const dragModeRef = useRef<'rotate' | 'pan'>('rotate');
  dragModeRef.current = dragMode;
  const pinchStartDistanceRef = useRef<number | null>(null);
  const pinchStartZoomRef = useRef<number>(1);
  const pinchStartMidRef = useRef<{ x: number; y: number } | null>(null);
  const hadMultiTouchRef = useRef<boolean>(false);
  const viewportSizeRef = useRef(viewportSize);
  viewportSizeRef.current = viewportSize;

  const applyCameraTransform = () => {
    const camera = cameraRef.current;
    if (!camera) return;
    const z = zoomRef.current;
    const maxPanX = z > 1.02 ? Math.min(3.8, (z - 1) * 2.4 + 0.4) : 0;
    const maxPanY = z > 1.02 ? Math.min(1.25, (z - 1) * 0.85 + 0.15) : 0;
    panXRef.current = Math.max(-maxPanX, Math.min(maxPanX, panXRef.current));
    panYRef.current = Math.max(-maxPanY, Math.min(maxPanY, panYRef.current));

    const aspect = camera.aspect > 0 ? camera.aspect : 1.45;
    const effectiveBaseZ =
      aspect < 1.45 ? BASE_CAMERA_Z * (1.45 / Math.max(0.95, aspect)) : BASE_CAMERA_Z;

    camera.position.set(panXRef.current, 1.75 + panYRef.current, effectiveBaseZ);
    camera.lookAt(panXRef.current, 1.55 + panYRef.current, 0);
    camera.zoom = z;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  };

  const updateZoom = (nextZoomRaw: number) => {
    const clamped = Number(Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, nextZoomRaw)).toFixed(2));
    zoomRef.current = clamped;
    if (clamped <= 1.05 && dragModeRef.current === 'pan') {
      setDragMode('rotate');
    } else if (clamped >= 1.25 && adminModeRef.current && dragModeRef.current === 'rotate') {
      setDragMode('pan');
    }
    applyCameraTransform();
    setZoomLevel(clamped);
    syncClimbMarkersInScene();
  };

  // Rebuild 3D climb holds & base markers whenever routes, selection, or pending admin point changes
  const syncClimbMarkersInScene = () => {
    const climbsGroup = climbsGroupRef.current;
    if (!climbsGroup) return;

    while (climbsGroup.children.length > 0) {
      const child = climbsGroup.children[0];
      climbsGroup.remove(child);
      if ('geometry' in child && child.geometry instanceof THREE.BufferGeometry) {
        child.geometry.dispose();
      }
      if ('material' in child && child.material) {
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        mats.forEach((m) => {
          if (m instanceof THREE.Material) m.dispose();
        });
      }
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
      // Slightly reduce world-space hold radius as user zooms in so crowded climbs separate cleanly
      const zoomScale = 1 / Math.pow(Math.max(1, zoomRef.current), 0.38);
      const holdRadius = (isSelected ? 0.15 : 0.105) * zoomScale;
      const normalOffset = holdRadius * 0.92 + 0.02;
      const holdSteps = [0.22, 0.42, 0.62, Math.max(0.75, normY)];
      const holdPoints: THREE.Vector3[] = [];

      holdSteps.forEach((stepY, stepIdx) => {
        const lateralJitter = (stepIdx % 2 === 0 ? -1 : 1) * 0.012;
        const surf = getWallSurfacePoint(normX + lateralJitter, stepY);
        const pos = new THREE.Vector3(
          surf.x + surf.nx * normalOffset,
          surf.y + surf.ny * normalOffset,
          surf.z + surf.nz * normalOffset
        );
        holdPoints.push(pos);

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

      // Connect holds with a route line that hugs the exterior contour of the wall when selected
      if (isSelected && holdPoints.length > 1) {
        const contourPoints: THREE.Vector3[] = [];
        for (let s = 0; s < holdSteps.length - 1; s++) {
          const y0 = holdSteps[s];
          const y1 = holdSteps[s + 1];
          const x0 = normX + (s % 2 === 0 ? -1 : 1) * 0.012;
          const x1 = normX + ((s + 1) % 2 === 0 ? -1 : 1) * 0.012;
          const subSteps = 4;
          for (let k = 0; k < subSteps; k++) {
            const t = k / subSteps;
            const surf = getWallSurfacePoint(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t);
            contourPoints.push(
              new THREE.Vector3(
                surf.x + surf.nx * (normalOffset + 0.015),
                surf.y + surf.ny * (normalOffset + 0.015),
                surf.z + surf.nz * (normalOffset + 0.015)
              )
            );
          }
        }
        contourPoints.push(holdPoints[holdPoints.length - 1]);
        const lineGeo = new THREE.BufferGeometry().setFromPoints(contourPoints);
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

    // If Admin clicked a spot on the wall, render a pulsing target beacon flush on the outer surface
    if (pendingPlacementRef.current) {
      const pt = pendingPlacementRef.current;
      const surf = getWallSurfacePoint(pt.wall_x, pt.wall_y);
      const beaconScale = 1 / Math.pow(Math.max(1, zoomRef.current), 0.38);
      const ringGeo = new THREE.TorusGeometry(0.22 * beaconScale, 0.045 * beaconScale, 12, 24);
      const ringMat = new THREE.MeshPhongMaterial({
        color: 0xffffff,
        emissive: new THREE.Color(BrandColors.orange),
        emissiveIntensity: 0.85,
      });
      const ringMesh = new THREE.Mesh(ringGeo, ringMat);
      const beaconOffset = 0.09 * beaconScale + 0.02;
      ringMesh.position.set(
        surf.x + surf.nx * beaconOffset,
        surf.y + surf.ny * beaconOffset,
        surf.z + surf.nz * beaconOffset
      );
      ringMesh.lookAt(
        surf.x + surf.nx * 2,
        surf.y + surf.ny * 2,
        surf.z + surf.nz * 2
      );
      climbsGroup.add(ringMesh);
    }
  };

  useEffect(() => {
    syncClimbMarkersInScene();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routes, selectedRouteId, pendingPlacement, isDark]);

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
          0.03,
          Math.min(0.97, (localPoint.x - WALL_MIN_X) / WALL_WIDTH)
        );
        const maxHeightAtHit = getWallMaxHeightAtX(localPoint.x);
        const normY = Math.max(
          0.1,
          Math.min(0.92, (localPoint.y - 0.22) / Math.max(0.5, maxHeightAtHit - 0.34))
        );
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

  // PanResponder for smooth 3D drag-to-rotate, two-finger pinch-to-zoom, pan when zoomed, + tap detection
  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onStartShouldSetPanResponderCapture: () => true,
      onMoveShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponderCapture: () => true,
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
      onPanResponderGrant: (evt) => {
        dragStartYawRef.current = yawRef.current;
        dragStartPitchRef.current = pitchRef.current;
        dragStartPanXRef.current = panXRef.current;
        dragStartPanYRef.current = panYRef.current;
        const touches = evt.nativeEvent.touches;
        if (touches && touches.length >= 2) {
          hadMultiTouchRef.current = true;
          const dx = touches[0].pageX - touches[1].pageX;
          const dy = touches[0].pageY - touches[1].pageY;
          pinchStartDistanceRef.current = Math.max(10, Math.hypot(dx, dy));
          pinchStartZoomRef.current = zoomRef.current;
          pinchStartMidRef.current = {
            x: (touches[0].pageX + touches[1].pageX) / 2,
            y: (touches[0].pageY + touches[1].pageY) / 2,
          };
        } else {
          hadMultiTouchRef.current = false;
          pinchStartDistanceRef.current = null;
          pinchStartMidRef.current = null;
        }
      },
      onPanResponderMove: (evt, gestureState) => {
        const touches = evt.nativeEvent.touches;
        if (touches && touches.length >= 2) {
          hadMultiTouchRef.current = true;
          const dx = touches[0].pageX - touches[1].pageX;
          const dy = touches[0].pageY - touches[1].pageY;
          const dist = Math.max(10, Math.hypot(dx, dy));
          const midX = (touches[0].pageX + touches[1].pageX) / 2;
          const midY = (touches[0].pageY + touches[1].pageY) / 2;

          if (pinchStartDistanceRef.current === null || pinchStartMidRef.current === null) {
            pinchStartDistanceRef.current = dist;
            pinchStartZoomRef.current = zoomRef.current;
            pinchStartMidRef.current = { x: midX, y: midY };
            dragStartPanXRef.current = panXRef.current;
            dragStartPanYRef.current = panYRef.current;
            return;
          }

          const scale = dist / pinchStartDistanceRef.current;
          const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, pinchStartZoomRef.current * scale));
          zoomRef.current = Number(nextZoom.toFixed(2));

          const panDeltaX = (midX - pinchStartMidRef.current.x) / Math.max(1, zoomRef.current);
          const panDeltaY = (midY - pinchStartMidRef.current.y) / Math.max(1, zoomRef.current);
          panXRef.current = dragStartPanXRef.current - panDeltaX * 0.018;
          panYRef.current = dragStartPanYRef.current + panDeltaY * 0.015;
          applyCameraTransform();
          return;
        }

        // Ignore single-finger jump right after lifting one finger from a pinch
        if (hadMultiTouchRef.current) {
          return;
        }

        // When in 'pan' mode (or zoomed in during Admin Placement), single-finger drag pans across the wall
        const shouldPan =
          zoomRef.current > 1.05 && (dragModeRef.current === 'pan' || adminModeRef.current);
        if (shouldPan) {
          const speed = 0.018 / Math.max(1, zoomRef.current * 0.65);
          panXRef.current = dragStartPanXRef.current - gestureState.dx * speed;
          panYRef.current = dragStartPanYRef.current + gestureState.dy * speed;
          applyCameraTransform();
          return;
        }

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
        if (hadMultiTouchRef.current) {
          hadMultiTouchRef.current = false;
          pinchStartDistanceRef.current = null;
          pinchStartMidRef.current = null;
          setZoomLevel(zoomRef.current);
          syncClimbMarkersInScene();
          return;
        }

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
    cameraRef.current = camera;
    applyCameraTransform();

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

  const syncWebRendererSize = (force = false) => {
    if (Platform.OS !== 'web') return;
    const canvas = webCanvasRef.current;
    const renderer = webRendererRef.current;
    const camera = cameraRef.current;
    if (!canvas || !renderer || !camera) return;

    const rect = canvas.getBoundingClientRect();
    const cssWidth = Math.round(rect.width || canvas.clientWidth || viewportSizeRef.current.width);
    const cssHeight = Math.round(rect.height || canvas.clientHeight || viewportSizeRef.current.height);
    if (cssWidth <= 0 || cssHeight <= 0) return;

    const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 3);
    const targetBufW = Math.floor(cssWidth * dpr);
    const targetBufH = Math.floor(cssHeight * dpr);
    const targetAspect = cssWidth / cssHeight;

    const needsResize =
      force ||
      canvas.width !== targetBufW ||
      canvas.height !== targetBufH ||
      renderer.getPixelRatio() !== dpr ||
      Math.abs(camera.aspect - targetAspect) > 0.001;

    if (needsResize) {
      renderer.setPixelRatio(dpr);
      renderer.setSize(cssWidth, cssHeight, false);
      camera.aspect = targetAspect;
      viewportSizeRef.current = { width: cssWidth, height: cssHeight };
      applyCameraTransform();
    }
  };

  // Web <canvas> initialization & animation loop
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const canvas = webCanvasRef.current;
    if (!canvas) return;

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    webRendererRef.current = renderer;

    const rect = canvas.getBoundingClientRect();
    const initialW = Math.round(rect.width || canvas.clientWidth || viewportSizeRef.current.width);
    const initialH = Math.round(rect.height || canvas.clientHeight || viewportSizeRef.current.height);
    const initialDpr = Math.min(
      typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
      3
    );

    renderer.setPixelRatio(initialDpr);
    renderer.setSize(Math.max(1, initialW), Math.max(1, initialH), false);

    setupThreeScene(renderer, Math.max(1, initialW), Math.max(1, initialH));
    syncWebRendererSize(true);

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const delta = -e.deltaY * 0.0022;
      updateZoom(zoomRef.current + delta);
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length >= 2) {
        e.preventDefault();
        hadMultiTouchRef.current = true;
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        pinchStartDistanceRef.current = Math.max(10, Math.hypot(dx, dy));
        pinchStartZoomRef.current = zoomRef.current;
        pinchStartMidRef.current = {
          x: (e.touches[0].clientX + e.touches[1].clientX) / 2,
          y: (e.touches[0].clientY + e.touches[1].clientY) / 2,
        };
        dragStartPanXRef.current = panXRef.current;
        dragStartPanYRef.current = panYRef.current;
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length >= 2) {
        e.preventDefault();
        hadMultiTouchRef.current = true;
        const dx = e.touches[0].clientX - e.touches[1].clientX;
        const dy = e.touches[0].clientY - e.touches[1].clientY;
        const dist = Math.max(10, Math.hypot(dx, dy));
        const midX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
        const midY = (e.touches[0].clientY + e.touches[1].clientY) / 2;

        if (pinchStartDistanceRef.current === null || pinchStartMidRef.current === null) {
          pinchStartDistanceRef.current = dist;
          pinchStartZoomRef.current = zoomRef.current;
          pinchStartMidRef.current = { x: midX, y: midY };
          dragStartPanXRef.current = panXRef.current;
          dragStartPanYRef.current = panYRef.current;
          return;
        }

        const scale = dist / pinchStartDistanceRef.current;
        const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, pinchStartZoomRef.current * scale));
        zoomRef.current = Number(nextZoom.toFixed(2));

        const panDeltaX = (midX - pinchStartMidRef.current.x) / Math.max(1, zoomRef.current);
        const panDeltaY = (midY - pinchStartMidRef.current.y) / Math.max(1, zoomRef.current);
        panXRef.current = dragStartPanXRef.current - panDeltaX * 0.018;
        panYRef.current = dragStartPanYRef.current + panDeltaY * 0.015;
        applyCameraTransform();
      }
    };

    const handleTouchEnd = (e: TouchEvent) => {
      if (hadMultiTouchRef.current && e.touches.length === 0) {
        pinchStartDistanceRef.current = null;
        pinchStartMidRef.current = null;
        setZoomLevel(zoomRef.current);
        syncClimbMarkersInScene();
        setTimeout(() => {
          hadMultiTouchRef.current = false;
        }, 50);
      }
    };

    const handleResizeOrVisibility = () => {
      syncWebRendererSize(true);
    };

    const handleContextLost = (e: Event) => {
      e.preventDefault();
    };

    const handleContextRestored = () => {
      syncWebRendererSize(true);
    };

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        syncWebRendererSize(false);
      });
      resizeObserver.observe(canvas);
    }

    canvas.addEventListener('wheel', handleWheel, { passive: false });
    canvas.addEventListener('touchstart', handleTouchStart, { passive: false });
    canvas.addEventListener('touchmove', handleTouchMove, { passive: false });
    canvas.addEventListener('touchend', handleTouchEnd);
    canvas.addEventListener('webglcontextlost', handleContextLost, false);
    canvas.addEventListener('webglcontextrestored', handleContextRestored, false);
    window.addEventListener('resize', handleResizeOrVisibility);
    window.visualViewport?.addEventListener('resize', handleResizeOrVisibility);
    document.addEventListener('visibilitychange', handleResizeOrVisibility);

    let animId = 0;
    const animate = () => {
      animId = requestAnimationFrame(animate);
      syncWebRendererSize(false);
      if (sceneRef.current && cameraRef.current) {
        renderer.render(sceneRef.current, cameraRef.current);
      }
    };
    animate();

    return () => {
      resizeObserver?.disconnect();
      canvas.removeEventListener('wheel', handleWheel);
      canvas.removeEventListener('touchstart', handleTouchStart);
      canvas.removeEventListener('touchmove', handleTouchMove);
      canvas.removeEventListener('touchend', handleTouchEnd);
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      canvas.removeEventListener('webglcontextrestored', handleContextRestored);
      window.removeEventListener('resize', handleResizeOrVisibility);
      window.visualViewport?.removeEventListener('resize', handleResizeOrVisibility);
      document.removeEventListener('visibilitychange', handleResizeOrVisibility);
      cancelAnimationFrame(animId);
      if (webRendererRef.current === renderer) {
        webRendererRef.current = null;
      }
      renderer.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDark]);

  // Keep WebGL drawing buffer & camera aspect synced whenever layout size updates
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    syncWebRendererSize(false);
  }, [viewportSize.width, viewportSize.height]);

  // Clean up native render loop on unmount
  useEffect(() => {
    return () => {
      if (nativeAnimIdRef.current !== null) {
        cancelAnimationFrame(nativeAnimIdRef.current);
        nativeAnimIdRef.current = null;
      }
      nativeRendererRef.current?.dispose();
      nativeRendererRef.current = null;
    };
  }, []);

  // Native iOS / Android Expo GL context handler
  const handleContextCreate = (gl: ExpoWebGLRenderingContext) => {
    if (nativeAnimIdRef.current !== null) {
      cancelAnimationFrame(nativeAnimIdRef.current);
      nativeAnimIdRef.current = null;
    }
    nativeRendererRef.current?.dispose();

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

    nativeRendererRef.current = renderer;
    let lastW = gl.drawingBufferWidth;
    let lastH = gl.drawingBufferHeight;

    renderer.setSize(lastW, lastH, false);
    setupThreeScene(renderer, lastW, lastH);

    const renderLoop = () => {
      nativeAnimIdRef.current = requestAnimationFrame(renderLoop);
      if (
        gl.drawingBufferWidth > 0 &&
        gl.drawingBufferHeight > 0 &&
        (gl.drawingBufferWidth !== lastW || gl.drawingBufferHeight !== lastH)
      ) {
        lastW = gl.drawingBufferWidth;
        lastH = gl.drawingBufferHeight;
        renderer.setSize(lastW, lastH, false);
        if (cameraRef.current) {
          cameraRef.current.aspect = lastW / lastH;
          cameraRef.current.updateProjectionMatrix();
        }
      }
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
    zoomRef.current = 1;
    panXRef.current = 0;
    panYRef.current = 0;
    if (wallPivotRef.current) {
      wallPivotRef.current.rotation.y = 0;
      wallPivotRef.current.rotation.x = 0.06;
    }
    applyCameraTransform();
    setCameraAngles({ yaw: 0, pitch: 0.06 });
    setZoomLevel(1);
    setDragMode('rotate');
    syncClimbMarkersInScene();
  };

  const selectedRoute = routes.find((r) => r.route_id === selectedRouteId) ?? null;

  const carouselScrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const carouselViewportWidthRef = useRef<number>(300);
  const circleOffsetsRef = useRef<Record<number, { x: number; width: number }>>({});
  const prevSelectedRouteIdRef = useRef<number | null>(selectedRouteId);
  const webHapticLabelRef = useRef<HTMLLabelElement | null>(null);

  const triggerSelectionVibration = () => {
    try {
      if (Platform.OS === 'web') {
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate(4);
        }
        // iOS 18+ Safari PWA supports native Taptic feedback when toggling a <input type="checkbox" switch> via its label
        webHapticLabelRef.current?.click();
      } else if (ExpoHaptics?.selectionAsync) {
        // Uses the iOS/Android Taptic selection tick (quiet picker-wheel tick instead of a loud 400ms buzz)
        void ExpoHaptics.selectionAsync();
      } else if (Platform.OS === 'android') {
        Vibration.vibrate(5);
      }
    } catch {
      // Ignore if device or browser blocks haptics
    }
  };

  // Vibrate and center the active circle in the horizontal carousel whenever the highlighted circle changes
  useEffect(() => {
    const prevId = prevSelectedRouteIdRef.current;
    prevSelectedRouteIdRef.current = selectedRouteId;

    if (selectedRouteId === null) return;

    if (prevId !== null && prevId !== selectedRouteId) {
      triggerSelectionVibration();
    }

    const itemLayout = circleOffsetsRef.current[selectedRouteId];
    if (itemLayout && carouselScrollRef.current) {
      const targetX = Math.max(
        0,
        itemLayout.x - carouselViewportWidthRef.current / 2 + itemLayout.width / 2
      );
      carouselScrollRef.current.scrollTo({ x: targetX, animated: true });
    }
  }, [selectedRouteId]);

  return (
    <View style={styles.wrapper}>
      {Platform.OS === 'web' && (
        <label
          ref={webHapticLabelRef}
          aria-hidden="true"
          style={{
            position: 'fixed',
            opacity: 0,
            pointerEvents: 'none',
            width: 0,
            height: 0,
            overflow: 'hidden',
          }}>
          <input type="checkbox" {...({ switch: '' } as Record<string, string>)} />
        </label>
      )}
      {/* Top caption & camera controls */}
      <View style={styles.topCaptionRow}>
        <Text style={styles.captionText}>
          {adminPlacementMode
            ? 'ADMIN MODE · Pinch/zoom in & tap the 3D wall to place a climb'
            : '3D Venture Out Wall · drag to rotate, pinch or +/− to zoom'}
        </Text>
        {(Math.abs(cameraAngles.yaw) > 0.04 ||
          Math.abs(cameraAngles.pitch - 0.06) > 0.04 ||
          Math.abs(zoomLevel - 1) > 0.04) && (
          <Pressable onPress={resetCameraView} style={styles.resetViewChip}>
            <Text style={styles.resetViewText}>Reset 3D View</Text>
          </Pressable>
        )}
      </View>

      {/* 3D Interactive Wall Viewport + Floating Zoom Controls */}
      <View style={styles.viewportOuterWrapper}>
        <View
          onLayout={handleLayout}
          {...panResponder.panHandlers}
          style={[
            styles.glViewport,
            { height: glHeight },
            adminPlacementMode && {
              borderColor: BrandColors.orange,
              borderWidth: 2,
            },
          ]}>
          {Platform.OS === 'web' ? (
            <canvas
              ref={webCanvasRef}
              style={{
                width: '100%',
                height: '100%',
                display: 'block',
                cursor: 'grab',
                touchAction: 'none',
                userSelect: 'none',
              }}
            />
          ) : (
            <View style={styles.nativeGl} pointerEvents="none">
              <GLView style={styles.nativeGl} onContextCreate={handleContextCreate} />
            </View>
          )}

          {/* Section labels overlay (Left Slab · Overhang · Right Slab) */}
          <View style={styles.wallSectionLabels} pointerEvents="none">
            <Text style={[styles.wallSectionTag, isCompact && styles.wallSectionTagCompact]}>
              LEFT SLAB
            </Text>
            <Text
              style={[
                styles.wallSectionTag,
                styles.wallSectionTagCenter,
                isCompact && styles.wallSectionTagCompact,
              ]}>
              OVERHANG PROW
            </Text>
            <Text style={[styles.wallSectionTag, isCompact && styles.wallSectionTagCompact]}>
              RIGHT SLAB
            </Text>
          </View>

          {/* Active climb HUD pill inside top-left of 3D window */}
          {selectedRoute && !adminPlacementMode && (
            <View
              style={[
                styles.selectedHudAnchor,
                { right: zoomLevel > 1.05 ? 166 : 108 },
              ]}
              pointerEvents="none">
              <View style={styles.selectedHudPill}>
                <View
                  style={[
                    styles.selectedHudDot,
                    { backgroundColor: resolveHoldColor(selectedRoute.color) },
                  ]}
                />
                <Text style={styles.selectedHudText} numberOfLines={1}>
                  #{selectedRoute.route_id} · {selectedRoute.color.toUpperCase()} (
                  {selectedRoute.wall_section ??
                    getWallSurfacePoint(selectedRoute.wall_x ?? 0.5, selectedRoute.wall_y ?? 0.5)
                      .section}
                  )
                </Text>
              </View>
            </View>
          )}
        </View>

        {/* Top-Right Floating Zoom Controls (outside PanResponder so taps never place climbs accidentally) */}
        <View style={styles.zoomControlsOverlay} pointerEvents="box-none">
          {zoomLevel > 1.05 && !adminPlacementMode && (
            <Pressable
              onPress={() => setDragMode((m) => (m === 'pan' ? 'rotate' : 'pan'))}
              style={styles.dragModeChip}>
              <Text style={styles.dragModeChipText}>
                {dragMode === 'pan' ? '⇄ Pan' : '↻ Orbit'}
              </Text>
            </Pressable>
          )}
          <View style={styles.zoomPillGroup}>
            <Pressable
              accessibilityLabel="Zoom out"
              onPress={() => updateZoom(zoomRef.current - 0.35)}
              disabled={zoomLevel <= MIN_ZOOM + 0.02}
              style={({ pressed }) => [
                styles.zoomButton,
                pressed && styles.zoomButtonPressed,
                zoomLevel <= MIN_ZOOM + 0.02 && styles.zoomButtonDisabled,
              ]}>
              <Text style={styles.zoomButtonText}>−</Text>
            </Pressable>
            <Text style={styles.zoomReadoutText}>{zoomLevel.toFixed(1)}x</Text>
            <Pressable
              accessibilityLabel="Zoom in"
              onPress={() => updateZoom(zoomRef.current + 0.35)}
              disabled={zoomLevel >= MAX_ZOOM - 0.02}
              style={({ pressed }) => [
                styles.zoomButton,
                pressed && styles.zoomButtonPressed,
                zoomLevel >= MAX_ZOOM - 0.02 && styles.zoomButtonDisabled,
              ]}>
              <Text style={styles.zoomButtonText}>+</Text>
            </Pressable>
          </View>
        </View>
      </View>

      {/* Bottom of the Wall: Single-row horizontal carousel of active climbs from left to right */}
      <View style={styles.baseCirclesBar}>
        <View style={styles.baseBarHeaderRow}>
          <Text style={styles.baseBarLabel}>
            ACTIVE CLIMBS (LEFT → RIGHT ON WALL)
          </Text>
        </View>

        {routes.length > 0 ? (
          <View
            style={styles.carouselViewport}
            onLayout={(e) => {
              const w = e.nativeEvent.layout.width;
              if (w > 0) {
                carouselViewportWidthRef.current = w;
              }
            }}>
            <ScrollView
              ref={carouselScrollRef}
              horizontal
              showsHorizontalScrollIndicator={false}
              bounces={false}
              contentContainerStyle={styles.circlesTrack}>
              {routes.map((route) => {
                const isSelected = route.route_id === selectedRouteId;
                const holdColor = resolveHoldColor(route.color);
                return (
                  <Pressable
                    key={route.route_id}
                    onLayout={(e) => {
                      const { x, width } = e.nativeEvent.layout;
                      circleOffsetsRef.current[route.route_id] = { x, width };
                    }}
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
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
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
  viewportOuterWrapper: {
    position: 'relative',
    width: '100%',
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
  zoomControlsOverlay: {
    position: 'absolute',
    top: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dragModeChip: {
    backgroundColor: 'rgba(20, 16, 17, 0.86)',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.18)',
  },
  dragModeChipText: {
    fontFamily: Fonts.mono,
    color: '#FFD8B8',
    fontSize: 10,
    fontWeight: '700',
  },
  zoomPillGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(20, 16, 17, 0.86)',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.18)',
    overflow: 'hidden',
  },
  zoomButton: {
    width: 28,
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomButtonPressed: {
    backgroundColor: 'rgba(255, 255, 255, 0.15)',
  },
  zoomButtonDisabled: {
    opacity: 0.35,
  },
  zoomButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
    lineHeight: 17,
  },
  zoomReadoutText: {
    fontFamily: Fonts.mono,
    color: '#E6DDD8',
    fontSize: 10,
    fontWeight: '700',
    paddingHorizontal: 4,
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
  wallSectionTagCompact: {
    fontSize: 8,
    letterSpacing: 0.5,
    paddingHorizontal: 4,
  },
  selectedHudAnchor: {
    position: 'absolute',
    top: 10,
    left: 10,
    alignItems: 'flex-start',
  },
  selectedHudPill: {
    maxWidth: '100%',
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
    flexShrink: 0,
  },
  selectedHudText: {
    color: '#F7F3EF',
    fontSize: 11,
    fontWeight: '700',
    flexShrink: 1,
  },
  baseCirclesBar: {
    backgroundColor: '#201C1D',
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    gap: 8,
    overflow: 'hidden',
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
  carouselViewport: {
    width: '100%',
    overflow: 'hidden',
  },
  circlesTrack: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: 4,
    gap: 14,
  },
  circleItem: {
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 4,
    flexShrink: 0,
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

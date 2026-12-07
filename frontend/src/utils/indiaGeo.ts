import type { FeatureCollection, MultiPolygon } from 'geojson';
import rawBoundary from '../data/indiaBoundary.json';

export const INDIA_BOUNDARY_GEOJSON = rawBoundary as FeatureCollection<MultiPolygon>;

type Ring = number[][];

function pointInRing(lng: number, lat: number, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];

    const intersects =
      yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi || 1e-12) + xi;
    if (intersects) {
      inside = !inside;
    }
  }
  return inside;
}

function pointInPolygon(lng: number, lat: number, rings: Ring[]): boolean {
  if (rings.length === 0 || !pointInRing(lng, lat, rings[0])) {
    return false;
  }
  for (let i = 1; i < rings.length; i++) {
    if (pointInRing(lng, lat, rings[i])) {
      return false;
    }
  }
  return true;
}

/**
 * Check if (lat, lng) lies inside India's official Survey of India boundary polygon.
 */
export function isPointInIndia(lat: number, lng: number): boolean {
  for (const feature of INDIA_BOUNDARY_GEOJSON.features) {
    const { geometry } = feature;
    if (!geometry || geometry.type !== 'MultiPolygon') continue;
    for (const polygonRings of geometry.coordinates) {
      if (pointInPolygon(lng, lat, polygonRings)) {
        return true;
      }
    }
  }
  return false;
}

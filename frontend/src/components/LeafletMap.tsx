import { useEffect, useRef } from 'react';
import L from 'leaflet';
import type { Severity, Ticket } from '../types';
import { CATEGORY_LABELS } from '../types';
import { INDIA_BOUNDARY_GEOJSON } from '../utils/indiaGeo';

const INDIA_CENTER: [number, number] = [22.5937, 78.9629];
const INDIA_FALLBACK_BOUNDS: L.LatLngTuple[] = [
  [6.75, 68.18],
  [37.08, 97.42],
];

const SEVERITY_COLOR: Record<Severity, string> = {
  HIGH: '#D7261E',
  MEDIUM: '#4A463F',
  LOW: '#151515',
};

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

interface LeafletMapProps {
  mode: 'picker' | 'tickets';
  pickedLat?: number | null;
  pickedLng?: number | null;
  locationSource?: 'GPS' | 'MAP_PIN' | 'SAMPLE_PRESET' | null;
  gpsIp?: string | null;
  onPickLocation?: (lat: number, lng: number) => void;
  tickets?: Ticket[];
  heightClass?: string;
}

export function LeafletMap({
  mode,
  pickedLat = null,
  pickedLng = null,
  locationSource = null,
  gpsIp = null,
  onPickLocation,
  tickets = [],
  heightClass = 'h-96',
}: LeafletMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const indiaBoundsRef = useRef<L.LatLngBounds | null>(null);
  const onPickRef = useRef(onPickLocation);
  onPickRef.current = onPickLocation;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const hasInitialPin = pickedLat !== null && pickedLng !== null;
    const map = L.map(containerRef.current, {
      center: mode === 'picker' && hasInitialPin ? [pickedLat, pickedLng] : INDIA_CENTER,
      zoom: mode === 'picker' && hasInitialPin ? 14 : 4,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    const boundaryLayer = L.geoJSON(INDIA_BOUNDARY_GEOJSON, {
      interactive: false,
      style: {
        color: '#151515',
        weight: 1.6,
        opacity: 0.85,
        fillColor: '#D7261E',
        fillOpacity: 0.03,
      },
    }).addTo(map);

    const indiaBounds = boundaryLayer.getBounds();
    indiaBoundsRef.current = indiaBounds.isValid()
      ? indiaBounds
      : L.latLngBounds(INDIA_FALLBACK_BOUNDS);

    if (!(mode === 'picker' && hasInitialPin)) {
      map.fitBounds(indiaBoundsRef.current, { padding: [14, 14] });
    }

    const layerGroup = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerRef.current = layerGroup;

    if (mode === 'picker') {
      map.on('click', (e: L.LeafletMouseEvent) => {
        onPickRef.current?.(Number(e.latlng.lat.toFixed(6)), Number(e.latlng.lng.toFixed(6)));
      });
    }

    const invalidateTimer = window.setTimeout(() => {
      map.invalidateSize();
      if (!(mode === 'picker' && pickedLat !== null && pickedLng !== null) && indiaBoundsRef.current) {
        map.fitBounds(indiaBoundsRef.current, { padding: [14, 14] });
      }
    }, 80);

    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            map.invalidateSize();
          })
        : null;
    if (observer && containerRef.current) {
      observer.observe(containerRef.current);
    }

    return () => {
      window.clearTimeout(invalidateTimer);
      observer?.disconnect();
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
      indiaBoundsRef.current = null;
    };
  }, [mode]);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();

    if (mode === 'picker') {
      if (pickedLat !== null && pickedLng !== null) {
        const ipLine =
          locationSource === 'GPS'
            ? `<br/><strong>IP:</strong> ${escapeHtml(gpsIp || 'Fetching...')}`
            : '';
        const marker = L.circleMarker([pickedLat, pickedLng], {
          radius: 10,
          color: '#151515',
          weight: 2,
          fillColor: '#D7261E',
          fillOpacity: 0.9,
        }).bindPopup(
          `<div style="font-family:'IBM Plex Mono',monospace;font-size:11px;"><strong>SELECTED PIN</strong>${ipLine}<br/>${pickedLat.toFixed(5)}, ${pickedLng.toFixed(5)}</div>`,
        );

        if (locationSource === 'GPS') {
          marker.bindTooltip(
            `<div>
              <div class="cs-gps-tooltip-title">GPS PIN</div>
              <div><strong>IP:</strong> ${escapeHtml(gpsIp || 'Resolving...')}</div>
              <div style="color:#4A463F;font-size:10px;">${pickedLat.toFixed(5)}, ${pickedLng.toFixed(5)}</div>
            </div>`,
            {
              permanent: true,
              direction: 'right',
              offset: [12, 0],
              className: 'cs-gps-tooltip',
            },
          );
        }

        marker.addTo(layer);
        if (locationSource === 'GPS') {
          marker.openTooltip();
        }
        if (map.getZoom() < 12) {
          map.setView([pickedLat, pickedLng], 15);
        } else {
          map.panTo([pickedLat, pickedLng]);
        }
      } else if (indiaBoundsRef.current) {
        map.fitBounds(indiaBoundsRef.current, { padding: [14, 14] });
      }
    } else {
      for (const t of tickets) {
        const color = SEVERITY_COLOR[t.severity] || '#4A463F';
        const sampleTag = t.is_sample ? 'SAMPLE DATA — DEMONSTRATION ONLY' : 'CITIZEN SUBMISSION';
        const duplicateOf =
          t.possible_duplicate_of ||
          (t.duplicate_flag && t.possible_duplicate_ids?.length
            ? t.possible_duplicate_ids[0]
            : null);
        const dupHtml = duplicateOf
          ? `<div style="margin-top:4px;font-size:11px;color:#D7261E;font-weight:700;font-family:'IBM Plex Mono',monospace;">POSSIBLE DUPLICATE OF ${escapeHtml(duplicateOf)}</div>`
          : '';
        const marker = L.circleMarker([t.lat, t.lng], {
          radius: 9,
          color: '#EFEADF',
          weight: 2,
          fillColor: color,
          fillOpacity: 0.92,
        });
        marker.bindPopup(
          `<div style="min-width:200px;font-size:12px;">
            <div class="cs-popup-title">${escapeHtml(t.ticket_id)}</div>
            <div class="cs-popup-meta">${escapeHtml(CATEGORY_LABELS[t.category] || t.category)} &bull; <strong>${escapeHtml(t.severity)}</strong></div>
            <div class="cs-popup-addr">${escapeHtml(t.readable_address)}</div>
            <div style="margin-top:4px;font-size:10px;font-family:'IBM Plex Mono',monospace;letter-spacing:0.12em;color:${t.is_sample ? '#4A463F' : '#151515'};font-weight:700;">${escapeHtml(sampleTag)}</div>
            ${dupHtml}
            <div class="cs-popup-status">Status: ${escapeHtml(t.status)}</div>
          </div>`,
        );
        marker.addTo(layer);
      }
    }
  }, [mode, pickedLat, pickedLng, locationSource, gpsIp, tickets]);

  return <div ref={containerRef} className={`w-full overflow-hidden ${heightClass}`} />;
}

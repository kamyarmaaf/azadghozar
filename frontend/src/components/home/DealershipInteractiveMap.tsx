'use client';

import { useEffect, useRef, useState } from 'react';
import type { Map as LeafletMap } from 'leaflet';
import 'leaflet/dist/leaflet.css';
import styles from './DealershipNetworkSection.module.css';

export type NorthProvince = 'گیلان' | 'مازندران';
export type MappedDealer = { id: string; city: string; province: NorthProvince; x: number; y: number; dealerIds: string[] };

const MAP_BOUNDS: [[number, number], [number, number]] = [[0, 0], [1100, 1210]];
const cityPoint = (dealer: MappedDealer): [number, number] => [1100 - dealer.y * 11, dealer.x * 12.1];

export function DealershipInteractiveMap({ dealers, selectedId, focusId, focusRequest, province, onSelect, onProvinceChange, reducedMotion }: {
  dealers: MappedDealer[];
  selectedId: string | null;
  focusId: string | null;
  focusRequest: number;
  province: NorthProvince | null;
  onSelect: (id: string) => void;
  onProvinceChange: (province: NorthProvince | null) => void;
  reducedMotion: boolean;
}) {
  const [leaflet, setLeaflet] = useState<typeof import('leaflet') | null>(null);
  const [failed, setFailed] = useState(false);
  const hostRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const callbacksRef = useRef({ onSelect, onProvinceChange });
  const selectedIdRef = useRef(selectedId);
  const provinceRef = useRef(province);
  useEffect(() => { provinceRef.current = province; }, [province]);
  const reducedMotionRef = useRef(reducedMotion);
  const provinceBoundsRef = useRef<Partial<Record<NorthProvince, [[number, number], [number, number]]>>>({});
  const markersRef = useRef<globalThis.Map<string, import('leaflet').Marker>>(new globalThis.Map());
  useEffect(() => { callbacksRef.current = { onSelect, onProvinceChange }; }, [onSelect, onProvinceChange]);
  useEffect(() => { selectedIdRef.current = selectedId; }, [selectedId]);
  useEffect(() => { reducedMotionRef.current = reducedMotion; }, [reducedMotion]);

  useEffect(() => {
    let cancelled = false;
    let map: LeafletMap | null = null;
    let revealObserver: IntersectionObserver | null = null;
    const controller = new AbortController();
    provinceBoundsRef.current = {};
    void (async () => {
      const L = await import('leaflet');
      if (cancelled || !hostRef.current) return;
      map = L.map(hostRef.current, { crs: L.CRS.Simple, zoomControl: false, attributionControl: false, scrollWheelZoom: false, touchZoom: true, dragging: true, minZoom: -2.5, maxZoom: 2, maxBounds: [[-180, -180], [1280, 1390]], maxBoundsViscosity: 0.8 });
      mapRef.current = map;
      map.fitBounds(MAP_BOUNDS, { padding: [12, 12], animate: false });
      L.imageOverlay('/images/dealership-network/iran-provinces-flat.svg', MAP_BOUNDS, { interactive: false, opacity: 0.92 }).addTo(map);
      setLeaflet(L);

      try {
        const response = await fetch('/images/dealership-network/iran-north-raised.svg', { signal: controller.signal });
        if (!response.ok) throw new Error('Province overlay unavailable');
        const svg = new DOMParser().parseFromString(await response.text(), 'image/svg+xml').documentElement as unknown as SVGSVGElement;
        svg.removeAttribute('aria-hidden');
        svg.classList.add(styles.raisedOverlay);
        const groups = Array.from(svg.querySelectorAll(':scope > g'));
        (['مازندران', 'گیلان'] as const).forEach((name, index) => {
          const group = groups[index];
          if (!group) return;
          const face = group.querySelector('use:last-of-type');
          if (!face) return;
          const hit = face.cloneNode(true) as SVGUseElement;
          hit.setAttribute('fill', 'rgba(0,0,0,0.001)');
          hit.setAttribute('stroke', 'none');
          hit.classList.add(styles.provinceHit);
          hit.setAttribute('role', 'button');
          hit.setAttribute('aria-label', `نمایش نمایندگی‌های ${name}`);
          hit.setAttribute('tabindex', '0');
          const activate = () => {
            const bounds = provinceBoundsRef.current[name];
            callbacksRef.current.onProvinceChange(name);
            if (bounds) {
              if (reducedMotionRef.current) map?.fitBounds(bounds, { padding: [45, 45], maxZoom: 0.85, animate: false });
              else map?.flyToBounds(bounds, { padding: [45, 45], maxZoom: 0.85, duration: 0.82 });
            }
          };
          group.addEventListener('click', activate);
          hit.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); activate(); } });
          group.appendChild(hit);
        });
        if (cancelled || !map) return;
        L.svgOverlay(svg, MAP_BOUNDS, { interactive: true }).addTo(map);
        revealObserver = new IntersectionObserver(([entry]) => {
          if (entry.isIntersecting) {
            svg.classList.add(styles.raisedVisible);
            revealObserver?.disconnect();
          }
        }, { threshold: 0.3 });
        revealObserver.observe(hostRef.current!);
        (['گیلان', 'مازندران'] as const).forEach((name) => {
          const use = svg.querySelector(`[aria-label="نمایش نمایندگی‌های ${name}"]`) as SVGGraphicsElement | null;
          if (!use) return;
          const box = use.getBBox();
          provinceBoundsRef.current[name] = [[1100 - box.y - box.height, box.x], [1100 - box.y, box.x + box.width]];
        });
      } catch { /* Base map and dealer markers remain usable if the decorative overlay fails. */ }

    })().catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; controller.abort(); revealObserver?.disconnect(); map?.remove(); mapRef.current = null; };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !leaflet) return;
    const L = leaflet;
    const markers = markersRef.current;
    dealers.forEach((dealer) => {
      const icon = L.divIcon({ className: styles.markerIcon, html: '<span></span>', iconSize: [22, 22], iconAnchor: [11, 11] });
      const marker = L.marker(cityPoint(dealer), { icon, title: dealer.city, alt: dealer.city });
      const label = document.createElement('span');
      label.textContent = dealer.city + (dealer.dealerIds.length > 1 ? ` · ${dealer.dealerIds.length.toLocaleString('fa-IR')} نمایندگی` : '');
      marker.bindTooltip(label, { direction: 'top', className: styles.markerTooltip });
      marker.on('click', () => {
        const index = dealer.dealerIds.indexOf(selectedIdRef.current ?? '');
        callbacksRef.current.onSelect(dealer.dealerIds[(index + 1) % dealer.dealerIds.length]);
      });
      markers.set(dealer.id, marker);
      if (!provinceRef.current || dealer.province === provinceRef.current) marker.addTo(map);
      marker.getElement()?.classList.toggle(styles.markerActive, dealer.dealerIds.includes(selectedIdRef.current ?? ''));
    });
    return () => { markers.forEach((marker) => marker.remove()); markers.clear(); };
  }, [dealers, leaflet]);

  useEffect(() => {
    const map = mapRef.current;
    const city = focusId ? dealers.find((dealer) => dealer.dealerIds.includes(focusId)) : null;
    const marker = city ? markersRef.current.get(city.id) : null;
    if (map && marker) {
      if (reducedMotion) map.setView(marker.getLatLng(), Math.max(map.getZoom(), 0.8), { animate: false });
      else map.flyTo(marker.getLatLng(), Math.max(map.getZoom(), 0.8), { duration: 0.82 });
    }
  }, [dealers, focusId, focusRequest, leaflet, reducedMotion]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    dealers.forEach((dealer) => {
      const marker = markersRef.current.get(dealer.id);
      if (!marker) return;
      if (!province || dealer.province === province) {
        marker.addTo(map);
        marker.getElement()?.setAttribute('aria-label', `نمایندگی‌های ${dealer.city} (مرکز تقریبی شهر)`);
        marker.getElement()?.classList.toggle(styles.markerActive, dealer.dealerIds.includes(selectedId ?? ''));
      } else map.removeLayer(marker);
    });
  }, [dealers, leaflet, province, selectedId]);

  const reset = () => {
    onProvinceChange(null);
    if (reducedMotion) mapRef.current?.fitBounds(MAP_BOUNDS, { padding: [12, 12], animate: false });
    else mapRef.current?.flyToBounds(MAP_BOUNDS, { padding: [12, 12], duration: 0.82 });
  };

  return <div className={styles.mapShell} aria-label="نقشه تعاملی نمایندگی‌های ایران">
    <div ref={hostRef} className={styles.leafletMap} />
    {failed && <p className={styles.mapError} role="status">نقشهٔ تعاملی در دسترس نیست.</p>}
    <div className={styles.mapControls} hidden={!leaflet || failed}>
      <button type="button" onClick={() => mapRef.current?.zoomIn()} aria-label="بزرگ‌نمایی نقشه">+</button>
      <button type="button" onClick={() => mapRef.current?.zoomOut()} aria-label="کوچک‌نمایی نقشه">−</button>
      <button type="button" onClick={reset} aria-label="بازگشت به نمای کامل ایران">ایران</button>
    </div>
    {province && <span className={styles.provinceLabel}>استان {province}</span>}
  </div>;
}

import React, { useState, useEffect, useRef, useMemo } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import proj4 from 'proj4';
import {
  Layers,
  MapPin,
  Maximize2,
  Minimize2,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Eye,
  Info,
  Search,
  Sliders,
  Filter,
  Globe,
  Sparkles,
  ShieldAlert,
  Download,
  Crosshair,
  Compass,
  CheckCircle2,
  FileSpreadsheet
} from 'lucide-react';
import { 
  ShpRecord, 
  LandRecord, 
  ShpFileSetStatus, 
  ShpDlrComparisonItem, 
  ShpAuditSummary,
  ShpTopologyIssue,
  ShpDissolveExtentResult
} from '../types';

// Define Proj4 coordinate systems
proj4.defs('EPSG:32644', '+proj=utm +zone=44 +datum=WGS84 +units=m +no_defs'); // Andhra Pradesh / Telangana East
proj4.defs('EPSG:32643', '+proj=utm +zone=43 +datum=WGS84 +units=m +no_defs'); // Andhra Pradesh / Karnataka West
proj4.defs('EPSG:3857', '+proj=merc +a=6378137 +b=6378137 +lat_ts=0 +lon_0=0 +x_0=0 +y_0=0 +k=1 +units=m +nadgrids=@null +wktext +no_defs');
proj4.defs('EPSG:4326', '+proj=longlat +datum=WGS84 +no_defs');

export interface ShpSatelliteMapProps {
  shpRecords: ShpRecord[];
  dlrRecords: LandRecord[];
  comparisonItems: ShpDlrComparisonItem[];
  shpStatus: ShpFileSetStatus;
  selectedItem: ShpDlrComparisonItem | null;
  onSelectItem: (item: ShpDlrComparisonItem | null) => void;
  selectedTopologyIssue?: ShpTopologyIssue | null;
  dissolveResult?: ShpDissolveExtentResult;
}

// Helper to check if a record or comparison item is classified as Poramboke
export function isPorambokeClassification(
  item?: ShpDlrComparisonItem | null,
  dlrRecord?: LandRecord | null,
  attributes?: Record<string, any>
): boolean {
  if (item) {
    if (item.dlrRecords && item.dlrRecords.length > 0) {
      const match = item.dlrRecords.some(r => {
        const broad = (r.landClassificationBroad || '').toLowerCase();
        const sub = (r.landClassificationSub || '').toLowerCase();
        const main = (r.landClassification || '').toLowerCase();
        const nat = (r.landNature || '').toLowerCase();
        const natBroad = (r.landNatureBroad || '').toLowerCase();
        return (
          broad.includes('poramboke') ||
          broad.includes('poramboku') ||
          sub.includes('poramboke') ||
          main.includes('poramboke') ||
          nat.includes('poramboke') ||
          natBroad.includes('poramboke')
        );
      });
      if (match) return true;
    }
    const classStr = (item.dlrClassification || '').toLowerCase();
    const natStr = (item.dlrLandNature || '').toLowerCase();
    if (classStr.includes('poramboke') || classStr.includes('poramboku') || natStr.includes('poramboke')) {
      return true;
    }
  }

  if (dlrRecord) {
    const broad = (dlrRecord.landClassificationBroad || '').toLowerCase();
    const sub = (dlrRecord.landClassificationSub || '').toLowerCase();
    const main = (dlrRecord.landClassification || '').toLowerCase();
    const nat = (dlrRecord.landNature || '').toLowerCase();
    const natBroad = (dlrRecord.landNatureBroad || '').toLowerCase();
    if (
      broad.includes('poramboke') ||
      broad.includes('poramboku') ||
      sub.includes('poramboke') ||
      main.includes('poramboke') ||
      nat.includes('poramboke') ||
      natBroad.includes('poramboke')
    ) {
      return true;
    }
  }

  if (attributes) {
    for (const [k, v] of Object.entries(attributes)) {
      const valStr = String(v).toLowerCase();
      if (
        (k.toLowerCase().includes('class') || k.toLowerCase().includes('nature') || k.toLowerCase().includes('type')) &&
        (valStr.includes('poramboke') || valStr.includes('poramboku'))
      ) {
        return true;
      }
    }
  }

  return false;
}

export type GovtLandCategory = 'NOT_ALLOTTED' | 'ALLOTTED' | null;

/**
 * Classifies Govt. land using ONLY the "Land Nature (Sub Category)" value of the DLR record(s) for the LPM:
 *  - "Govt.Land (Not Allotted)"                                   -> NOT_ALLOTTED (white border)
 *  - "Govt.Land Alloted,Assigned (D-Patta)" /
 *    "Govt.Land Alloted,Assigned in the Year (....)"              -> ALLOTTED (brown)
 */
export function getGovtLandCategory(item?: ShpDlrComparisonItem | null): GovtLandCategory {
  const subs: string[] = (item?.dlrRecords || []).map(r => r.landNatureSub || '');
  let allotted = false;
  for (const raw of subs) {
    const t = raw.toLowerCase().replace(/\s+/g, ' ');
    if (!/govt|government/.test(t)) continue;
    if (/not\s*allot+ed/.test(t)) return 'NOT_ALLOTTED';
    if (/allot+ed/.test(t)) allotted = true;
  }
  return allotted ? 'ALLOTTED' : null;
}

export default function ShpSatelliteMap({
  shpRecords,
  dlrRecords,
  comparisonItems,
  shpStatus,
  selectedItem,
  onSelectItem,
  selectedTopologyIssue,
  dissolveResult
}: ShpSatelliteMapProps) {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const polygonLayerGroupRef = useRef<L.FeatureGroup | null>(null);
  const dissolvedLayerGroupRef = useRef<L.FeatureGroup | null>(null);
  const villageBoundaryGroupRef = useRef<L.FeatureGroup | null>(null);
  const labelsLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const baseTileLayerRef = useRef<L.TileLayer | null>(null);
  const highlightGroupRef = useRef<L.FeatureGroup | null>(null);
  // Remembers what the village auto-fit was last done for, so option tweaks don't undo a search zoom
  const lastFitRef = useRef<{ records: ShpRecord[] | null; crs: string | null }>({ records: null, crs: null });

  // User Interactive Settings
  const [baseMapType, setBaseMapType] = useState<'google_satellite' | 'google_hybrid' | 'esri_satellite' | 'osm'>('google_satellite');
  const selectedCrsRef = useRef<string>('EPSG:32644');
  const [selectedCrs, setSelectedCrs] = useState<string>('EPSG:32644');
  selectedCrsRef.current = selectedCrs;
  const [polygonOpacity, setPolygonOpacity] = useState<number>(0.85);
  const [showLabels, setShowLabels] = useState<boolean>(true);
  const [showVillageBoundary, setShowVillageBoundary] = useState<boolean>(true);
  const [layerDisplayMode, setLayerDisplayMode] = useState<'ALL_PARCELS' | 'DISSOLVED_CONTINUOUS' | 'OVERLAY'>('ALL_PARCELS');
  const [mapFilter, setMapFilter] = useState<'ALL' | 'PORAMBOKE_ONLY' | 'PRIVATE_ONLY' | 'MISMATCH_ONLY'>('ALL');
  const [searchLpm, setSearchLpm] = useState<string>('');
  const [surveyQuery, setSurveyQuery] = useState<string>('');
  const [showSurveySuggest, setShowSurveySuggest] = useState<boolean>(false);
  // LPMs found via search: zoomed to + outlined, but NOT opened (details only open on click)
  const [highlightedLpms, setHighlightedLpms] = useState<string[]>([]);
  const [searchNote, setSearchNote] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [cursorCoords, setCursorCoords] = useState<{ lat: number; lng: number; utmX?: number; utmY?: number } | null>(null);
  // User-selectable colours for Govt. land (Land Nature - Sub Category)
  const [govtStyle, setGovtStyle] = useState({
    naFillOn: false, naFill: '#ffffff', naBorder: '#ffffff',
    alFillOn: true, alFill: '#92400e', alBorder: '#78350f'
  });
  const resizeObsRef = useRef<ResizeObserver | null>(null);
  const fitToVillageRef = useRef<() => void>(() => {});
  const villageFitBoundsRef = useRef<L.LatLngBounds | null>(null);
  const fitPendingRef = useRef<boolean>(false);
  const [villageBoundsInfo, setVillageBoundsInfo] = useState<{ minLat: number; maxLat: number; minLng: number; maxLng: number } | null>(null);

  // Fit the map to the village boundary (tight fit, correct even if the container was hidden / resized)
  const fitToVillage = () => {
    const map = mapInstanceRef.current;
    const b = villageFitBoundsRef.current;
    if (!map || !b || !b.isValid()) return;
    try {
      map.invalidateSize({ animate: false });
      const sz = map.getSize();
      if (sz.x < 50 || sz.y < 50) { fitPendingRef.current = true; return; }
      fitPendingRef.current = false;
      map.fitBounds(b, { padding: [14, 14], maxZoom: 20, animate: false });
    } catch (err) { console.warn('fitToVillage failed', err); }
  };

  fitToVillageRef.current = fitToVillage;

  // Map LPM lookup to Comparison Item
  const itemMap = useMemo(() => {
    const map = new Map<string, ShpDlrComparisonItem>();
    comparisonItems.forEach(item => {
      map.set(item.lpmNo.trim(), item);
    });
    return map;
  }, [comparisonItems]);

  // Survey No -> LPMs index (built from SHP attributes + DLR rows). One survey no. can span several LPMs.
  const surveyEntries = useMemo(() => {
    const normKey = (v: string) => v.toLowerCase().replace(/\s+/g, '');
    const lpmsWithGeometry = new Set<string>();
    shpRecords.forEach(r => {
      if (r.geometry?.points && r.geometry.points.length >= 3) lpmsWithGeometry.add(r.lpmNo.trim());
    });
    const index = new Map<string, { label: string; lpms: Set<string> }>();
    const add = (raw: string | undefined, lpm: string | undefined) => {
      if (!raw || !lpm) return;
      const lpmKey = lpm.trim();
      if (!lpmsWithGeometry.has(lpmKey)) return;
      String(raw).split(/[,;&\n]+/).forEach(part => {
        const label = part.trim();
        if (!label || label === '---' || label === '-') return;
        const key = normKey(label);
        let entry = index.get(key);
        if (!entry) { entry = { label, lpms: new Set<string>() }; index.set(key, entry); }
        entry.lpms.add(lpmKey);
      });
    };
    shpRecords.forEach(r => add(r.surveyNo, r.lpmNo));
    comparisonItems.forEach(it => {
      add(it.shpSurveyNo, it.lpmNo);
      add(it.dlrSurveyNo, it.lpmNo);
      (it.dlrRecords || []).forEach(d => add(d.surveyNo, it.lpmNo));
    });
    return Array.from(index.entries())
      .map(([key, v]) => ({ key, label: v.label, lpms: Array.from(v.lpms) }))
      .sort((a, b) => a.label.localeCompare(b.label, undefined, { numeric: true, sensitivity: 'base' }));
  }, [shpRecords, comparisonItems]);

  const surveySuggestions = useMemo(() => {
    const q = surveyQuery.toLowerCase().replace(/\s+/g, '');
    if (!q) return surveyEntries.slice(0, 15);
    const starts = surveyEntries.filter(e => e.key.startsWith(q));
    const contains = surveyEntries.filter(e => !e.key.startsWith(q) && e.key.includes(q));
    return [...starts, ...contains].slice(0, 15);
  }, [surveyEntries, surveyQuery]);

  // Determine CRS / EPSG from PRJ string if available
  useEffect(() => {
    if (shpStatus.crsInfo) {
      const prjUpper = shpStatus.crsInfo.toUpperCase();
      if (prjUpper.includes('UTM ZONE 44N') || prjUpper.includes('UTM_ZONE_44N') || prjUpper.includes('32644')) {
        setSelectedCrs('EPSG:32644');
      } else if (prjUpper.includes('UTM ZONE 43N') || prjUpper.includes('UTM_ZONE_43N') || prjUpper.includes('32643')) {
        setSelectedCrs('EPSG:32643');
      } else if (prjUpper.includes('WGS 84') && !prjUpper.includes('UTM')) {
        setSelectedCrs('EPSG:4326');
      }
    }
  }, [shpStatus.crsInfo]);

  // Compute Poramboke Metrics
  const porambokeMetrics = useMemo(() => {
    let porambokeCount = 0;
    let porambokeAcreage = 0;
    let privateCount = 0;
    let privateAcreage = 0;

    let notAllottedCount = 0;
    let notAllottedAcreage = 0;
    let allottedCount = 0;
    let allottedAcreage = 0;

    shpRecords.forEach(shp => {
      const compItem = itemMap.get(shp.lpmNo.trim());
      const isPoramboke = isPorambokeClassification(compItem, null, shp.attributes);
      const govt = getGovtLandCategory(compItem);
      if (govt === 'NOT_ALLOTTED') { notAllottedCount++; notAllottedAcreage += shp.areaAcres; }
      if (govt === 'ALLOTTED') { allottedCount++; allottedAcreage += shp.areaAcres; }
      if (isPoramboke) {
        porambokeCount++;
        porambokeAcreage += shp.areaAcres;
      } else {
        privateCount++;
        privateAcreage += shp.areaAcres;
      }
    });

    return {
      porambokeCount,
      porambokeAcreage: Number(porambokeAcreage.toFixed(3)),
      privateCount,
      privateAcreage: Number(privateAcreage.toFixed(3)),
      notAllottedCount,
      notAllottedAcreage: Number(notAllottedAcreage.toFixed(3)),
      allottedCount,
      allottedAcreage: Number(allottedAcreage.toFixed(3)),
      totalCount: shpRecords.length,
      totalAcreage: Number((porambokeAcreage + privateAcreage).toFixed(3))
    };
  }, [shpRecords, itemMap]);

  // Convert raw SHP coordinates to Lat/Lng based on selected CRS
  const projectPointsToLatLng = (points: [number, number][], sourceCrs: string): [number, number][] => {
    if (!points || points.length === 0) return [];
    
    // Check if points are already Lat/Lng (WGS84 approx: Lat 5-38, Lng 65-100)
    const firstP = points[0];
    const isAlreadyLatLng = Math.abs(firstP[0]) <= 180 && Math.abs(firstP[1]) <= 90;

    if (sourceCrs === 'EPSG:4326' || isAlreadyLatLng) {
      // In WGS84: points[i][0] is Longitude, points[i][1] is Latitude
      return points.map(([lng, lat]) => [lat, lng]);
    }

    try {
      return points.map(([x, y]) => {
        const [lng, lat] = proj4(sourceCrs, 'EPSG:4326', [x, y]);
        return [lat, lng]; // Leaflet accepts [lat, lng]
      });
    } catch (err) {
      console.warn(`Reprojection error with ${sourceCrs}:`, err);
      // Fallback projection using UTM 44N default
      try {
        return points.map(([x, y]) => {
          const [lng, lat] = proj4('EPSG:32644', 'EPSG:4326', [x, y]);
          return [lat, lng];
        });
      } catch {
        return [];
      }
    }
  };

  // Reproject every parcel ONCE per layer / CRS (proj4 per vertex on every redraw was the main cause of map lag)
  const latLngCache = useMemo(() => {
    const cache = new Map<string, [number, number][]>();
    for (const shp of shpRecords) {
      const pts = shp.geometry?.points;
      if (!pts || pts.length < 3) continue;
      cache.set(shp.id, projectPointsToLatLng(pts as [number, number][], selectedCrs));
    }
    return cache;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shpRecords, selectedCrs]);
  const getLatLngs = (shp: ShpRecord): [number, number][] =>
    latLngCache.get(shp.id) ?? (shp.geometry?.points ? projectPointsToLatLng(shp.geometry.points as [number, number][], selectedCrs) : []);

  // Zoom-gated labels: thousands of DOM label markers are what freezes the map when zoomed out
  const [zoomLevel, setZoomLevel] = useState<number>(16);
  const labelsAllowed = shpRecords.length <= 300 || zoomLevel >= 17;

  // Base tile layer URLs
  const getTileUrl = (type: typeof baseMapType) => {
    switch (type) {
      case 'google_satellite':
        return 'https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}';
      case 'google_hybrid':
        return 'https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}';
      case 'esri_satellite':
        return 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
      case 'osm':
        return 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
      default:
        return 'https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}';
    }
  };

  const getTileAttribution = (type: typeof baseMapType) => {
    switch (type) {
      case 'google_satellite':
      case 'google_hybrid':
        return 'Imagery &copy; Google Maps Satellite, Cadastral GIS Engine';
      case 'esri_satellite':
        return 'Tiles &copy; Esri &mdash; Source: Esri, i-cubed, USDA, USGS, AEX, GeoEye';
      case 'osm':
        return '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
    }
  };

  // 1. Initialize Leaflet Map Instance
  useEffect(() => {
    if (!mapContainerRef.current) return;

    if (!mapInstanceRef.current) {
      const map = L.map(mapContainerRef.current, {
        center: [16.14, 80.55], // Andhra Pradesh default
        zoom: 16,
        zoomControl: false, // Custom toolbar controls
        attributionControl: false,
        preferCanvas: true // draw thousands of parcels on one <canvas> instead of thousands of SVG nodes
      });
      map.on('zoomend', () => setZoomLevel(map.getZoom()));

      // Layer groups
      const villageBoundaryGroup = L.featureGroup().addTo(map);
      const dissolvedGroup = L.featureGroup().addTo(map);
      const polygonGroup = L.featureGroup().addTo(map);
      const labelsGroup = L.layerGroup().addTo(map);

      // Dedicated pane for search highlights: sits above parcels, ignores the mouse so clicks reach the parcel below
      map.createPane('searchHighlightPane');
      const hlPane = map.getPane('searchHighlightPane');
      if (hlPane) { hlPane.style.zIndex = '450'; hlPane.style.pointerEvents = 'none'; }
      highlightGroupRef.current = L.featureGroup().addTo(map);

      villageBoundaryGroupRef.current = villageBoundaryGroup;
      dissolvedLayerGroupRef.current = dissolvedGroup;
      polygonLayerGroupRef.current = polygonGroup;
      labelsLayerGroupRef.current = labelsGroup;

      // Base tile layer
      const baseTile = L.tileLayer(getTileUrl(baseMapType), {
        maxZoom: 21,
        maxNativeZoom: 20,
        subdomains: ['mt0', 'mt1', 'mt2', 'mt3']
      }).addTo(map);

      baseTileLayerRef.current = baseTile;

      // Attribution
      L.control.attribution({ position: 'bottomright', prefix: false })
        .addAttribution(getTileAttribution(baseMapType))
        .addTo(map);

      // Track cursor coordinates
      // Throttled to one update per animation frame (every mouse move used to re-render this whole 1,400-line component)
      let rafPending = false;
      let lastEvt: L.LeafletMouseEvent | null = null;
      map.on('mousemove', (e: L.LeafletMouseEvent) => {
        lastEvt = e;
        if (rafPending) return;
        rafPending = true;
        requestAnimationFrame(() => {
          rafPending = false;
          if (!lastEvt) return;
          const lat = Number(lastEvt.latlng.lat.toFixed(6));
          const lng = Number(lastEvt.latlng.lng.toFixed(6));
          try {
            const [utmX, utmY] = proj4('EPSG:4326', selectedCrsRef.current, [lng, lat]);
            setCursorCoords({ lat, lng, utmX: Math.round(utmX), utmY: Math.round(utmY) });
          } catch {
            setCursorCoords({ lat, lng });
          }
        });
      });

      // Metric scale bar (bottom-left) so distances can be read on the satellite view
      L.control.scale({ position: 'bottomleft', imperial: false, maxWidth: 140 }).addTo(map);

      // Keep the map correct when its container is resized / first shown (tab switch, fullscreen, window resize)
      try {
        const ro = new ResizeObserver(() => {
          const m = mapInstanceRef.current;
          if (!m) return;
          m.invalidateSize({ animate: false });
          if (fitPendingRef.current) fitToVillageRef.current();
        });
        ro.observe(mapContainerRef.current);
        resizeObsRef.current = ro;
      } catch { /* ResizeObserver unavailable */ }

      mapInstanceRef.current = map;
    }

    return () => {
      // Free the map, its tile layers and event listeners when leaving the tab (it used to leak on every tab switch)
      try {
        resizeObsRef.current?.disconnect(); resizeObsRef.current = null;
        if (mapInstanceRef.current) {
          mapInstanceRef.current.off();
          mapInstanceRef.current.remove();
        }
      } catch { /* ignore */ }
      mapInstanceRef.current = null;
      polygonLayerGroupRef.current = null;
      dissolvedLayerGroupRef.current = null;
      villageBoundaryGroupRef.current = null;
      labelsLayerGroupRef.current = null;
      highlightGroupRef.current = null;
      baseTileLayerRef.current = null;
    };
  }, []);

  // 2. Handle Basemap Change
  useEffect(() => {
    if (!mapInstanceRef.current || !baseTileLayerRef.current) return;
    mapInstanceRef.current.removeLayer(baseTileLayerRef.current);

    const newBase = L.tileLayer(getTileUrl(baseMapType), {
      maxZoom: 21,
      maxNativeZoom: 20,
      subdomains: ['mt0', 'mt1', 'mt2', 'mt3']
    }).addTo(mapInstanceRef.current);

    newBase.bringToBack();
    baseTileLayerRef.current = newBase;
  }, [baseMapType]);

  // 3. Render SHP Polygons with exact styling rules, Dissolved Feature & Village Outer Boundary with +100m Buffer
  useEffect(() => {
    const map = mapInstanceRef.current;
    const polygonGroup = polygonLayerGroupRef.current;
    const dissolvedGroup = dissolvedLayerGroupRef.current;
    const villageBoundaryGroup = villageBoundaryGroupRef.current;
    const labelsGroup = labelsLayerGroupRef.current;

    if (!map || !polygonGroup || !labelsGroup) return;

    polygonGroup.clearLayers();
    labelsGroup.clearLayers();
    if (dissolvedGroup) dissolvedGroup.clearLayers();
    if (villageBoundaryGroup) villageBoundaryGroup.clearLayers();

    if (shpRecords.length === 0) return;

    const allParcelsLatLng: [number, number][] = [];

    // First collect all valid parcel coordinates across all records to establish village footprint
    shpRecords.forEach(shp => {
      if (!shp.geometry?.points || shp.geometry.points.length < 3) return;
      const latLngPoints = getLatLngs(shp);
      if (latLngPoints.length >= 3) {
        latLngPoints.forEach(pt => allParcelsLatLng.push(pt));
      }
    });

    if (allParcelsLatLng.length === 0) return;

    // Calculate outermost village bounds
    let minLat = allParcelsLatLng[0][0];
    let maxLat = allParcelsLatLng[0][0];
    let minLng = allParcelsLatLng[0][1];
    let maxLng = allParcelsLatLng[0][1];

    for (const [lat, lng] of allParcelsLatLng) {
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
    }

    setVillageBoundsInfo({ minLat, maxLat, minLng, maxLng });

    // Calculate 100 meters extra buffer in degrees
    // 1 deg latitude ≈ 111,320 meters
    const latPaddingDeg = 100 / 111320; // ~0.000898 deg
    const avgLat = (minLat + maxLat) / 2;
    // 1 deg longitude ≈ 111,320 * cos(avgLat) meters
    const lngPaddingDeg = 100 / (111320 * Math.cos((avgLat * Math.PI) / 180));

    const villageOuterCoreBounds = L.latLngBounds([minLat, minLng], [maxLat, maxLng]);
    const village100mBufferedBounds = L.latLngBounds(
      [minLat - latPaddingDeg, minLng - lngPaddingDeg],
      [maxLat + latPaddingDeg, maxLng + lngPaddingDeg]
    );

    // Fit extent: the village boundary itself. A few stray parcels far away (wrong CRS / bad geometry) must not shrink
    // the whole village on screen, so extreme outliers are trimmed (0.5% - 99.5%) when they inflate the extent a lot.
    let fitBounds = villageOuterCoreBounds;
    if (allParcelsLatLng.length > 200) {
      const lats = allParcelsLatLng.map(p => p[0]).sort((a, b) => a - b);
      const lngs = allParcelsLatLng.map(p => p[1]).sort((a, b) => a - b);
      const q = (arr: number[], f: number) => arr[Math.min(arr.length - 1, Math.max(0, Math.floor(arr.length * f)))];
      const rMinLat = q(lats, 0.005), rMaxLat = q(lats, 0.995), rMinLng = q(lngs, 0.005), rMaxLng = q(lngs, 0.995);
      const fullH = maxLat - minLat, fullW = maxLng - minLng;
      const robH = rMaxLat - rMinLat, robW = rMaxLng - rMinLng;
      if ((robH > 0 && fullH > robH * 3) || (robW > 0 && fullW > robW * 3)) {
        fitBounds = L.latLngBounds([rMinLat, rMinLng], [rMaxLat, rMaxLng]);
      }
    }
    villageFitBoundsRef.current = fitBounds;

    // Keep panning inside the village + a margin (never smaller than the fit extent, so nothing gets cut off)
    map.setMaxBounds(village100mBufferedBounds.pad(0.25));
    map.options.maxBoundsViscosity = 0.8;
    // Allow zooming out far enough to see the whole village (a fixed minZoom of 13 cropped large villages)
    try {
      map.invalidateSize({ animate: false });
      const sz = map.getSize();
      if (sz.x > 50 && sz.y > 50) {
        map.setMinZoom(Math.max(3, map.getBoundsZoom(village100mBufferedBounds.pad(0.25), false) - 1));
      } else {
        map.setMinZoom(10);
      }
    } catch { map.setMinZoom(10); }

    // Draw Village Outer Boundary & +100m Buffer Layer
    if (villageBoundaryGroup && showVillageBoundary) {
      // 1. +100m Survey Buffer Perimeter Polygon
      const bufferBoxPoints: [number, number][] = [
        [minLat - latPaddingDeg, minLng - lngPaddingDeg],
        [maxLat + latPaddingDeg, minLng - lngPaddingDeg],
        [maxLat + latPaddingDeg, maxLng + lngPaddingDeg],
        [minLat - latPaddingDeg, maxLng + lngPaddingDeg]
      ];

      const bufferPolygon = L.polygon(bufferBoxPoints, {
        color: '#06b6d4', // Cyan
        weight: 2,
        dashArray: '6, 6',
        fillColor: '#0891b2',
        fillOpacity: 0.05,
        interactive: true
      });

      bufferPolygon.bindTooltip(
        `<div class="p-1 text-xs font-mono font-bold text-cyan-900">
          🛡️ Village Outer Boundary + 100m Survey Buffer Limit
          <div class="text-[10px] text-slate-500 font-normal">Map pan restricted within this outer zone</div>
        </div>`,
        { sticky: true }
      );

      villageBoundaryGroup.addLayer(bufferPolygon);

      // 2. Village Outermost Cadastral Envelope Line
      const coreBoxPoints: [number, number][] = [
        [minLat, minLng],
        [maxLat, minLng],
        [maxLat, maxLng],
        [minLat, maxLng]
      ];

      const corePerimeter = L.polyline(coreBoxPoints.concat([[minLat, minLng]]), {
        color: '#f59e0b', // Amber / Gold
        weight: 2.5,
        dashArray: '8, 4',
        interactive: true
      });

      corePerimeter.bindTooltip(
        `<div class="p-1 text-xs font-mono font-bold text-amber-900">
          🚩 Concerned Village Cadastral Outer Limit
        </div>`,
        { sticky: true }
      );

      villageBoundaryGroup.addLayer(corePerimeter);
    }

    // 3. Render Dissolved Continuous Feature (Single Mass with internal borders removed)
    if (dissolvedGroup && (layerDisplayMode === 'DISSOLVED_CONTINUOUS' || layerDisplayMode === 'OVERLAY')) {
      if (dissolveResult?.dissolvedRings && dissolveResult.dissolvedRings.length > 0) {
        dissolveResult.dissolvedRings.forEach((ring, idx) => {
          const ringLatLng = projectPointsToLatLng(ring, selectedCrs);
          if (ringLatLng.length >= 3) {
            const dissolvedPoly = L.polygon(ringLatLng, {
              color: '#10b981', // Emerald green border
              weight: 3.5,
              fillColor: '#059669', // Emerald mass
              fillOpacity: 0.35,
              interactive: true
            });

            const dissolvedTooltip = `
              <div class="p-2.5 font-sans text-xs space-y-1.5 min-w-[240px]">
                <div class="flex items-center justify-between border-b border-emerald-200 pb-1 text-emerald-900">
                  <span class="font-black text-sm flex items-center gap-1.5">
                    <span>🧩</span> Village Dissolve Extent
                  </span>
                  <span class="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-300">
                    Continuous Mass
                  </span>
                </div>
                <div class="text-[11px] text-slate-700 leading-snug">
                  Merged <strong>${shpRecords.length}</strong> parcel polygons into a single continuous shape with all internal shared borders erased.
                </div>
                <div class="grid grid-cols-2 gap-1.5 bg-emerald-50/80 p-2 rounded-lg border border-emerald-200/80 text-xs">
                  <div>
                    <span class="text-[10px] uppercase font-bold text-emerald-800">Dissolved Area:</span>
                    <div class="font-black font-mono text-emerald-950">${dissolveResult.dissolvedAreaAcres.toFixed(3)} Ac</div>
                    <div class="text-[9px] text-emerald-700 font-mono">${dissolveResult.dissolvedAreaSqMeters.toLocaleString()} m²</div>
                  </div>
                  <div>
                    <span class="text-[10px] uppercase font-bold text-slate-600">Gross Parcel Sum:</span>
                    <div class="font-black font-mono text-slate-900">${dissolveResult.sumOfIndividualExtentsAcres.toFixed(3)} Ac</div>
                    <div class="text-[9px] text-slate-500 font-mono">${dissolveResult.sumOfIndividualExtentsHectares.toFixed(3)} Ha</div>
                  </div>
                </div>
                <div class="flex justify-between text-[11px] text-emerald-900 font-medium pt-1">
                  <span>Erased Internal Borders:</span>
                  <strong class="font-mono text-emerald-950">${dissolveResult.sharedBordersErasedCount} lines (${dissolveResult.sharedBordersLengthMeters.toLocaleString()} m)</strong>
                </div>
                <div class="flex justify-between text-[11px] text-emerald-900 font-medium">
                  <span>Dissolved Perimeter:</span>
                  <strong class="font-mono text-emerald-950">${dissolveResult.dissolvedPerimeterMeters.toLocaleString()} m</strong>
                </div>
              </div>
            `;

            dissolvedPoly.bindTooltip(dissolvedTooltip, {
              sticky: true,
              direction: 'top',
              className: 'custom-leaflet-tooltip shadow-2xl border border-emerald-300 rounded-xl bg-white/95 backdrop-blur-xs'
            });

            dissolvedGroup.addLayer(dissolvedPoly);
          }
        });
      }
    }

    // 4. Render each individual parcel
    if (layerDisplayMode === 'ALL_PARCELS' || layerDisplayMode === 'OVERLAY') {
      shpRecords.forEach(shp => {
      if (!shp.geometry?.points || shp.geometry.points.length < 3) return;

      const compItem = itemMap.get(shp.lpmNo.trim());
      const isPoramboke = isPorambokeClassification(compItem, null, shp.attributes);
      const isSelected = selectedItem?.lpmNo === shp.lpmNo;
      const isMismatch = compItem?.status === 'AREA_MISMATCH';
      const govtCat = getGovtLandCategory(compItem);

      // Map filter checks
      if (mapFilter === 'PORAMBOKE_ONLY' && !isPoramboke) return;
      if (mapFilter === 'PRIVATE_ONLY' && isPoramboke) return;
      if (mapFilter === 'MISMATCH_ONLY' && !isMismatch) return;

      // Project coordinates
      const latLngPoints = getLatLngs(shp);
      if (latLngPoints.length < 3) return;

      // STYLING RULE MANDATES:
      // 1. Poramboke LPM: Pink fill color with distinctive boundary
      // 2. Remaining LPM: Black boundary with transparent fill to keep Google Satellite visible
      const basePolygonOptions: L.PolylineOptions = isPoramboke
        ? {
            // Highlight Poramboke LPM areas with Pink fill color
            fillColor: '#f43f5e', // Vibrant Pink / Rose
            fillOpacity: isSelected ? 0.90 : polygonOpacity * 0.70,
            color: isSelected ? '#fbbf24' : '#db2777', // Glowing amber if selected, deep pink border
            weight: isSelected ? 3.5 : 2.0,
            dashArray: undefined
          }
        : {
            // Display the remaining LPM data with a black boundary, while keeping satellite background visible
            fillColor: '#000000',
            fillOpacity: isSelected ? 0.35 : polygonOpacity * 0.04, // Translucent / transparent fill
            color: isSelected ? '#fbbf24' : '#000000', // Black boundary as mandated
            weight: isSelected ? 3.5 : 2.0,
            dashArray: undefined
          };

      // Govt. land overlays (from Land Nature - Sub Category):
      //  Not Allotted -> WHITE border (pink fill is kept where the parcel is also Poramboke)
      //  Allotted / Assigned (D-Patta, Assigned in the Year ...) -> BROWN
      let polygonOptions: L.PolylineOptions = basePolygonOptions;
      if (govtCat === 'NOT_ALLOTTED') {
        polygonOptions = {
          ...basePolygonOptions,
          color: isSelected ? '#fbbf24' : govtStyle.naBorder,
          weight: 3.5,
          dashArray: undefined,
          ...(govtStyle.naFillOn && !isPoramboke ? { fillColor: govtStyle.naFill, fillOpacity: isSelected ? 0.90 : polygonOpacity * 0.70 } : {})
        };
      } else if (govtCat === 'ALLOTTED') {
        polygonOptions = {
          ...basePolygonOptions,
          ...(govtStyle.alFillOn
            ? { fillColor: govtStyle.alFill, fillOpacity: isSelected ? 0.90 : polygonOpacity * 0.70 }
            : {}),
          color: isSelected ? '#fbbf24' : govtStyle.alBorder,
          weight: isSelected ? 3.5 : 2.5,
          dashArray: undefined
        };
      }

      const polygon = L.polygon(latLngPoints, polygonOptions);

      // Interactive Hover & Click
      polygon.on('mouseover', function (this: L.Polygon) {
        if (!isSelected) {
          this.setStyle({
            weight: 3.5,
            color: govtCat === 'NOT_ALLOTTED' ? govtStyle.naBorder : govtCat === 'ALLOTTED' ? govtStyle.alBorder : isPoramboke ? '#ec4899' : '#38bdf8', // Neon blue / pink highlight on hover
            fillOpacity: isPoramboke ? 0.85 : 0.20
          });
          this.bringToFront();
        }
      });

      polygon.on('mouseout', function (this: L.Polygon) {
        if (!isSelected) {
          this.setStyle(polygonOptions);
        }
      });

      polygon.on('click', () => {
        if (compItem) {
          onSelectItem(compItem);
        }
      });

      // Rich Cadastral Popup / Tooltip
      const pattadarDisplay = compItem?.dlrPattadarName && compItem.dlrPattadarName !== '---' 
        ? compItem.dlrPattadarName 
        : (shp.pattadarName || 'No Ledger Name');
      const syKhataDisplay = `Sy: ${compItem?.dlrSurveyNo || shp.surveyNo || '---'} | Kh: ${compItem?.dlrKhataNo || shp.khataNo || '---'}`;

      const tooltipContent = `
        <div class="p-2 font-sans text-xs space-y-1.5 min-w-[210px]">
          <div class="flex items-center justify-between border-b border-slate-200 pb-1">
            <span class="font-black text-slate-900 text-sm">LPM #${shp.lpmNo}</span>
            <span class="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider ${
              isPoramboke ? 'bg-pink-100 text-pink-800 border border-pink-300' : 'bg-slate-100 text-slate-800 border border-slate-300'
            }">
              ${isPoramboke ? '🌸 Poramboke' : '⬛ Standard / Patta'}
            </span>
          </div>
          ${govtCat ? `<div class="text-[11px] font-bold ${govtCat === 'NOT_ALLOTTED' ? 'text-slate-700' : 'text-amber-800'}">${govtCat === 'NOT_ALLOTTED' ? '⬜ Govt. Land (Not Allotted)' : '🟫 Govt. Land Allotted / Assigned'}</div>` : ''}
          <div class="text-[11px] text-slate-600 font-medium">
            <strong>Pattadar:</strong> ${pattadarDisplay}
          </div>
          <div class="text-[11px] text-slate-500 font-mono">
            ${syKhataDisplay}
          </div>
          <div class="flex justify-between items-center text-[11px] bg-slate-50 p-1.5 rounded border border-slate-200/80">
            <span class="text-slate-500">GIS SHP Area:</span>
            <span class="font-bold font-mono text-slate-900">${shp.areaAcres.toFixed(3)} Ac</span>
          </div>
          ${compItem ? `
            <div class="flex justify-between items-center text-[11px] bg-slate-50 p-1.5 rounded border border-slate-200/80">
              <span class="text-slate-500">DLR Extent:</span>
              <span class="font-bold font-mono text-blue-700">${compItem.dlrExtent.toFixed(3)} Ac</span>
            </div>
          ` : ''}
          <div class="text-[10px] text-slate-400 italic pt-0.5 text-right">
            Click to view full dossier & geometry
          </div>
        </div>
      `;

      polygon.bindTooltip(tooltipContent, {
        sticky: true,
        direction: 'top',
        className: 'custom-leaflet-tooltip shadow-xl border border-slate-200 rounded-xl bg-white/95 backdrop-blur-xs'
      });

      polygonGroup.addLayer(polygon);

      // Centroid Label
      if (showLabels && labelsAllowed) {
        const polyCenter = polygon.getBounds().getCenter();
        const labelHtml = `
          <div class="px-1.5 py-0.5 rounded text-[10px] font-mono font-black pointer-events-none whitespace-nowrap shadow-md ${
            govtCat === 'ALLOTTED'
              ? 'bg-amber-800 text-white border border-amber-300'
            : govtCat === 'NOT_ALLOTTED'
              ? 'bg-pink-600 text-white border-2 border-white'
            : isPoramboke 
              ? 'bg-pink-600 text-white border border-pink-300' 
              : 'bg-black/85 text-white border border-white/40'
          }">
            ${shp.lpmNo}
          </div>
        `;
        const labelMarker = L.marker(polyCenter, {
          icon: L.divIcon({
            html: labelHtml,
            className: 'custom-lpm-label',
            iconSize: [30, 16],
            iconAnchor: [15, 8]
          }),
          interactive: false
        });
        labelsGroup.addLayer(labelMarker);
      }
    });
    }

    // Auto-fit to restricted 100m village bounds only when the data or CRS changed
    // (NOT on filter/opacity/selection changes, otherwise a search zoom would be undone).
    const needsFit = lastFitRef.current.records !== shpRecords || lastFitRef.current.crs !== selectedCrs;
    if (needsFit) {
      lastFitRef.current = { records: shpRecords, crs: selectedCrs };
      try {
        fitToVillage();
      } catch (err) {
        console.warn("Could not auto fit village bounds:", err);
      }
    }
  }, [shpRecords, selectedCrs, polygonOpacity, showLabels, labelsAllowed, showVillageBoundary, layerDisplayMode, mapFilter, selectedItem, itemMap, dissolveResult, latLngCache, govtStyle]);

  // 4. Pan & Zoom to selected LPM when selected from parent table or search
  useEffect(() => {
    if (!selectedItem || !mapInstanceRef.current) return;
    const targetShp = shpRecords.find(s => s.lpmNo.trim() === selectedItem.lpmNo.trim());
    if (targetShp?.geometry?.points && targetShp.geometry.points.length > 0) {
      const latLngPoints = getLatLngs(targetShp);
      if (latLngPoints.length > 0) {
        const bounds = L.latLngBounds(latLngPoints as L.LatLngTuple[]);
        mapInstanceRef.current.fitBounds(bounds, { padding: [80, 80], maxZoom: 19 });
      }
    }
  }, [selectedItem, selectedCrs]);

  // Outline the searched LPM(s) on top of the map (no popup / no details)
  useEffect(() => {
    const group = highlightGroupRef.current;
    if (!group) return;
    group.clearLayers();
    if (highlightedLpms.length === 0) return;
    const wanted = new Set(highlightedLpms);
    shpRecords.forEach(shp => {
      if (!wanted.has(shp.lpmNo.trim()) || !shp.geometry?.points || shp.geometry.points.length < 3) return;
      const pts = getLatLngs(shp);
      if (pts.length < 3) return;
      group.addLayer(L.polygon(pts, {
        pane: 'searchHighlightPane',
        color: '#22d3ee',
        weight: 4,
        fill: false,
        interactive: false,
        className: 'lpm-search-highlight'
      }));
    });
  }, [highlightedLpms, shpRecords, selectedCrs]);

  // Clear any stale highlight when a different shapefile is loaded
  useEffect(() => {
    setHighlightedLpms([]);
    setSearchNote(null);
  }, [shpRecords]);

  // Zoom to one or more LPMs WITHOUT selecting them (selection = opening details, which only happens on click)
  const focusOnLpms = (lpmNos: string[], noteText: string): boolean => {
    const map = mapInstanceRef.current;
    if (!map) return false;
    const wanted = new Set(lpmNos.map(l => l.trim().toLowerCase()));
    const allLatLngs: L.LatLngTuple[] = [];
    const foundLpms = new Set<string>();
    shpRecords.forEach(shp => {
      if (!wanted.has(shp.lpmNo.trim().toLowerCase()) || !shp.geometry?.points || shp.geometry.points.length < 3) return;
      const pts = getLatLngs(shp);
      if (pts.length < 3) return;
      pts.forEach(p => allLatLngs.push(p as L.LatLngTuple));
      foundLpms.add(shp.lpmNo.trim());
    });
    if (allLatLngs.length === 0) return false;

    // Make sure the searched parcel is actually drawn (a filter / dissolved-only mode would hide it)
    if (mapFilter !== 'ALL') setMapFilter('ALL');
    if (layerDisplayMode === 'DISSOLVED_CONTINUOUS') setLayerDisplayMode('ALL_PARCELS');

    setHighlightedLpms(Array.from(foundLpms));
    setSearchNote({ kind: 'ok', text: noteText });
    map.flyToBounds(L.latLngBounds(allLatLngs), { padding: [70, 70], maxZoom: 20, duration: 0.9 });
    return true;
  };

  // Zoom control handlers
  const handleZoomIn = () => mapInstanceRef.current?.zoomIn();
  const handleZoomOut = () => mapInstanceRef.current?.zoomOut();
  const handleResetView = () => { fitToVillage(); };

  // LPM search: zoom in + outline only. Details open when the user clicks the parcel.
  const handleSearchLpm = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchLpm.trim();
    if (!q) return;
    const ok = focusOnLpms([q], `LPM ${q} located — click the highlighted parcel to open its details`);
    if (!ok) setSearchNote({ kind: 'err', text: `LPM "${q}" was not found on the map (no shapefile geometry for it).` });
  };

  const zoomToSurveyEntry = (entry: { label: string; lpms: string[] }) => {
    setSurveyQuery(entry.label);
    setShowSurveySuggest(false);
    const lpmText = entry.lpms.length > 6 ? `${entry.lpms.slice(0, 6).join(', ')} +${entry.lpms.length - 6} more` : entry.lpms.join(', ');
    focusOnLpms(entry.lpms, `Survey No ${entry.label} → LPM ${lpmText} — click a highlighted parcel to open its details`);
  };

  // Survey No search: exact match first, then all sub-divisions ("106" -> 106/1, 106/2 ...), then a single partial match
  const handleSearchSurvey = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = surveyQuery.trim();
    if (!raw) return;
    const q = raw.toLowerCase().replace(/\s+/g, '');
    const exact = surveyEntries.find(en => en.key === q);
    if (exact) { zoomToSurveyEntry(exact); return; }
    const subs = surveyEntries.filter(en => en.key.startsWith(q + '/') || en.key.startsWith(q + '-'));
    if (subs.length > 0) {
      const lpms: string[] = Array.from(new Set<string>(subs.flatMap(en => en.lpms)));
      zoomToSurveyEntry({ label: `${raw} (all sub-divisions)`, lpms });
      setSurveyQuery(raw);
      return;
    }
    if (surveySuggestions.length === 1) { zoomToSurveyEntry(surveySuggestions[0]); return; }
    setShowSurveySuggest(surveySuggestions.length > 1);
    setSearchNote({
      kind: 'err',
      text: surveySuggestions.length > 1
        ? `Several survey numbers match "${raw}" — pick one from the list.`
        : `Survey No "${raw}" was not found on the map.`
    });
  };

  const clearSearchFocus = () => {
    setHighlightedLpms([]);
    setSearchNote(null);
  };

  return (
    <div 
      id="shp-satellite-map-section" 
      className={`bg-white rounded-3xl border border-slate-200/90 shadow-sm overflow-hidden transition-all duration-300 ${
        isFullscreen ? 'fixed inset-4 z-50 shadow-2xl flex flex-col' : 'relative mt-8'
      }`}
    >
      {/* 1. Header Section */}
      <div className="p-5 md:p-6 border-b border-slate-200/80 bg-linear-to-r from-slate-900 via-slate-850 to-slate-900 text-white flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="p-2 bg-emerald-500/20 text-emerald-400 rounded-xl border border-emerald-500/30">
              <Globe className="w-5 h-5" />
            </div>
            <h3 className="text-lg font-black tracking-tight text-white flex items-center gap-2">
              Google Satellite GIS Cadastral Map View
              <span className="text-[11px] font-mono px-2 py-0.5 bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 rounded-full font-bold">
                EPSG: {selectedCrs}
              </span>
              <span className="text-[11px] font-mono px-2.5 py-0.5 bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 rounded-full font-bold flex items-center gap-1">
                🛡️ Restricted: Village Map + 100m Outer Buffer
              </span>
            </h3>
          </div>
          <p className="text-xs text-slate-300 mt-1 max-w-3xl leading-relaxed">
            High-resolution satellite basemap overlay aligned with ESRI Shapefile vector parcels. 
            <strong className="text-pink-300 ml-1">🌸 Poramboke LPMs highlighted in Pink</strong>, remaining land parcels rendered with 
            <strong className="text-slate-200 ml-1">⬛ Black Cadastral Boundaries</strong> over the satellite ground layer.
          </p>
        </div>

        {/* Poramboke, Private & Dissolved Extent KPI Badges */}
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Dissolved Village Area Badge */}
          {dissolveResult && (
            <div className="bg-emerald-950/80 border border-emerald-500/40 rounded-2xl px-3.5 py-2 text-xs flex items-center space-x-2.5">
              <span className="w-3.5 h-3.5 rounded-full bg-emerald-400 shadow-sm shadow-emerald-400/50 flex-shrink-0" />
              <div>
                <div className="text-[10px] uppercase font-bold text-emerald-300 tracking-wider">
                  Dissolved Area (Unified)
                </div>
                <div className="font-black text-white text-xs">
                  {dissolveResult.dissolvedAreaAcres.toFixed(3)} Ac &bull; {dissolveResult.sharedBordersErasedCount} borders erased
                </div>
              </div>
            </div>
          )}

          {/* Poramboke Badge */}
          <div className="bg-pink-950/80 border border-pink-500/40 rounded-2xl px-3.5 py-2 text-xs flex items-center space-x-2.5">
            <span className="w-3.5 h-3.5 rounded-full bg-pink-500 shadow-sm shadow-pink-500/50 flex-shrink-0 animate-pulse" />
            <div>
              <div className="text-[10px] uppercase font-bold text-pink-300 tracking-wider">
                Poramboke LPMs (Pink)
              </div>
              <div className="font-black text-white text-xs">
                {porambokeMetrics.porambokeCount} parcels &bull; {porambokeMetrics.porambokeAcreage.toFixed(3)} Ac
              </div>
            </div>
          </div>

          {/* Govt. Land (Not Allotted) Badge */}
          <div className="bg-slate-800/90 border border-white/60 rounded-2xl px-3.5 py-2 text-xs flex items-center space-x-2.5">
            <span className="w-3.5 h-3.5 rounded border-2 flex-shrink-0" style={{ borderColor: govtStyle.naBorder, backgroundColor: govtStyle.naFillOn ? govtStyle.naFill : 'transparent' }} />
            <div>
              <div className="text-[10px] uppercase font-bold text-slate-200 tracking-wider">
                Govt. Land - Not Allotted (White Border)
              </div>
              <div className="font-black text-white text-xs">
                {porambokeMetrics.notAllottedCount} parcels &bull; {porambokeMetrics.notAllottedAcreage.toFixed(3)} Ac
              </div>
              <div className="flex items-center gap-1.5 mt-1 text-[10px] text-slate-300">
                <label className="flex items-center gap-1 cursor-pointer"><input type="checkbox" checked={govtStyle.naFillOn} onChange={e => setGovtStyle(g => ({ ...g, naFillOn: e.target.checked }))} />Fill</label>
                <input type="color" title="Fill colour" value={govtStyle.naFill} onChange={e => setGovtStyle(g => ({ ...g, naFill: e.target.value, naFillOn: true }))} className="w-5 h-5 p-0 border-0 bg-transparent cursor-pointer" />
                <span>Border</span>
                <input type="color" title="Border colour" value={govtStyle.naBorder} onChange={e => setGovtStyle(g => ({ ...g, naBorder: e.target.value }))} className="w-5 h-5 p-0 border-0 bg-transparent cursor-pointer" />
                <button type="button" onClick={() => setGovtStyle(g => ({ ...g, naFillOn: false, naFill: '#ffffff', naBorder: '#ffffff' }))} className="underline text-slate-400 hover:text-white cursor-pointer">Reset</button>
              </div>
            </div>
          </div>

          {/* Govt. Land Allotted / Assigned Badge */}
          <div className="bg-amber-950/80 border border-amber-700/60 rounded-2xl px-3.5 py-2 text-xs flex items-center space-x-2.5">
            <span className="w-3.5 h-3.5 rounded border flex-shrink-0" style={{ borderColor: govtStyle.alBorder, backgroundColor: govtStyle.alFillOn ? govtStyle.alFill : 'transparent' }} />
            <div>
              <div className="text-[10px] uppercase font-bold text-amber-300 tracking-wider">
                Govt. Land - Allotted / Assigned (Brown)
              </div>
              <div className="font-black text-white text-xs">
                {porambokeMetrics.allottedCount} parcels &bull; {porambokeMetrics.allottedAcreage.toFixed(3)} Ac
              </div>
              <div className="flex items-center gap-1.5 mt-1 text-[10px] text-amber-200">
                <label className="flex items-center gap-1 cursor-pointer"><input type="checkbox" checked={govtStyle.alFillOn} onChange={e => setGovtStyle(g => ({ ...g, alFillOn: e.target.checked }))} />Fill</label>
                <input type="color" title="Fill colour" value={govtStyle.alFill} onChange={e => setGovtStyle(g => ({ ...g, alFill: e.target.value, alFillOn: true }))} className="w-5 h-5 p-0 border-0 bg-transparent cursor-pointer" />
                <span>Border</span>
                <input type="color" title="Border colour" value={govtStyle.alBorder} onChange={e => setGovtStyle(g => ({ ...g, alBorder: e.target.value }))} className="w-5 h-5 p-0 border-0 bg-transparent cursor-pointer" />
                <button type="button" onClick={() => setGovtStyle(g => ({ ...g, alFillOn: true, alFill: '#92400e', alBorder: '#78350f' }))} className="underline text-amber-400 hover:text-white cursor-pointer">Reset</button>
              </div>
            </div>
          </div>

          {/* Patta / Standard Badge */}
          <div className="bg-slate-800/90 border border-slate-700 rounded-2xl px-3.5 py-2 text-xs flex items-center space-x-2.5">
            <span className="w-3.5 h-3.5 rounded border-2 border-slate-300 bg-transparent flex-shrink-0" />
            <div>
              <div className="text-[10px] uppercase font-bold text-slate-300 tracking-wider">
                Standard / Patta (Black Border)
              </div>
              <div className="font-black text-white text-xs">
                {porambokeMetrics.privateCount} parcels &bull; {porambokeMetrics.privateAcreage.toFixed(3)} Ac
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 2. Interactive Map Controls Toolbar */}
      <div className="bg-slate-50/90 border-b border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
        {/* Left Toolbar: Layer View Mode, Basemap & CRS Selector */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Layer View Mode (Parcels vs Dissolved vs Combined) */}
          <div className="flex items-center bg-white rounded-xl p-1 border border-slate-200 shadow-2xs">
            <span className="text-[11px] font-bold text-slate-500 px-2 flex items-center gap-1">
              Mode:
            </span>
            <button
              onClick={() => setLayerDisplayMode('ALL_PARCELS')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                layerDisplayMode === 'ALL_PARCELS'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
              title="Display all individual land parcels"
            >
              🗺️ Parcels
            </button>
            <button
              onClick={() => setLayerDisplayMode('DISSOLVED_CONTINUOUS')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer flex items-center gap-1 ${
                layerDisplayMode === 'DISSOLVED_CONTINUOUS'
                  ? 'bg-emerald-700 text-white shadow-xs'
                  : 'text-emerald-800 hover:text-emerald-950 hover:bg-emerald-50'
              }`}
              title="Dissolve: Erase internal touching borders and display continuous village mass"
            >
              <span>🧩 Dissolved Mass</span>
            </button>
            <button
              onClick={() => setLayerDisplayMode('OVERLAY')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                layerDisplayMode === 'OVERLAY'
                  ? 'bg-indigo-700 text-white shadow-xs'
                  : 'text-indigo-700 hover:text-indigo-950 hover:bg-indigo-50'
              }`}
              title="Show both individual cadastral boundaries and dissolved village envelope"
            >
              ✨ Overlay
            </button>
          </div>

          {/* Basemap Toggle */}
          <div className="flex items-center bg-white rounded-xl p-1 border border-slate-200 shadow-2xs">
            <span className="text-[11px] font-bold text-slate-500 px-2 flex items-center gap-1">
              <Layers className="w-3.5 h-3.5" /> Basemap:
            </span>
            <button
              onClick={() => setBaseMapType('google_satellite')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                baseMapType === 'google_satellite'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              🛰️ Google Satellite
            </button>
            <button
              onClick={() => setBaseMapType('google_hybrid')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                baseMapType === 'google_hybrid'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              🗺️ Google Hybrid
            </button>
            <button
              onClick={() => setBaseMapType('esri_satellite')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                baseMapType === 'esri_satellite'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              🌐 ESRI Imagery
            </button>
            <button
              onClick={() => setBaseMapType('osm')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                baseMapType === 'osm'
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              🧭 OpenStreetMap
            </button>
          </div>

          {/* EPSG / CRS Selector */}
          <div className="flex items-center bg-white rounded-xl px-2.5 py-1 border border-slate-200 shadow-2xs gap-1.5">
            <Compass className="w-3.5 h-3.5 text-indigo-600" />
            <span className="font-bold text-slate-600 text-[11px]">CRS:</span>
            <select
              value={selectedCrs}
              onChange={(e) => setSelectedCrs(e.target.value)}
              className="bg-transparent text-slate-800 text-[11px] font-mono font-bold focus:outline-hidden cursor-pointer"
            >
              <option value="EPSG:32644">EPSG:32644 (UTM Zone 44N - AP East)</option>
              <option value="EPSG:32643">EPSG:32643 (UTM Zone 43N - AP West)</option>
              <option value="EPSG:4326">EPSG:4326 (WGS 84 Lat/Long)</option>
              <option value="EPSG:3857">EPSG:3857 (Web Mercator)</option>
            </select>
          </div>
        </div>

        {/* Right Toolbar: Filters, Opacity, LPM Search & Map Actions */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Quick Search LPM */}
          <form onSubmit={handleSearchLpm} className="relative flex items-center">
            <input
              type="text"
              placeholder="Find LPM (e.g. 106)..."
              value={searchLpm}
              onChange={(e) => { setSearchLpm(e.target.value); if (searchNote?.kind === 'err') setSearchNote(null); }}
              className="pl-7 pr-3 py-1 bg-white border border-slate-200 rounded-xl text-[11px] w-36 focus:w-44 transition-all focus:outline-hidden focus:ring-1 focus:ring-slate-900 font-mono"
            />
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 pointer-events-none" />
          </form>

          {/* Quick Search Survey No -> zooms to the LPM(s) of that survey number */}
          <form onSubmit={handleSearchSurvey} className="relative flex items-center">
            <input
              type="text"
              placeholder="Find Survey No (e.g. 106/1)..."
              value={surveyQuery}
              onChange={(e) => { setSurveyQuery(e.target.value); setShowSurveySuggest(true); if (searchNote?.kind === 'err') setSearchNote(null); }}
              onFocus={() => setShowSurveySuggest(true)}
              onBlur={() => setShowSurveySuggest(false)}
              autoComplete="off"
              className="pl-7 pr-3 py-1 bg-white border border-slate-200 rounded-xl text-[11px] w-44 focus:w-56 transition-all focus:outline-hidden focus:ring-1 focus:ring-slate-900 font-mono"
            />
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 pointer-events-none" />
            {showSurveySuggest && surveySuggestions.length > 0 && (
              <ul
                className="absolute top-full left-0 mt-1 w-64 max-h-60 overflow-y-auto bg-white border border-slate-200 rounded-xl shadow-xl z-30 py-1"
                onMouseDown={(e) => e.preventDefault()}
              >
                {surveySuggestions.map(en => (
                  <li key={en.key}>
                    <button
                      type="button"
                      onClick={() => zoomToSurveyEntry(en)}
                      className="w-full flex items-center justify-between gap-2 px-3 py-1.5 text-left text-[11px] hover:bg-slate-100 cursor-pointer"
                    >
                      <span className="font-mono font-bold text-slate-900">Sy {en.label}</span>
                      <span className="text-[10px] text-slate-500 truncate">LPM {en.lpms.slice(0, 3).join(', ')}{en.lpms.length > 3 ? ` +${en.lpms.length - 3}` : ''}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </form>

          {/* Layer Filter Toggle */}
          <div className="flex items-center bg-white rounded-xl px-2.5 py-1 border border-slate-200 shadow-2xs gap-1.5">
            <Filter className="w-3.5 h-3.5 text-slate-500" />
            <select
              value={mapFilter}
              onChange={(e) => setMapFilter(e.target.value as any)}
              className="bg-transparent text-slate-800 text-[11px] font-bold focus:outline-hidden cursor-pointer"
            >
              <option value="ALL">Show All LPMs ({porambokeMetrics.totalCount})</option>
              <option value="PORAMBOKE_ONLY">🌸 Poramboke Only ({porambokeMetrics.porambokeCount})</option>
              <option value="PRIVATE_ONLY">⬛ Patta / Private Only ({porambokeMetrics.privateCount})</option>
              <option value="MISMATCH_ONLY">⚠️ Area Mismatches Only</option>
            </select>
          </div>

          {/* Opacity Slider */}
          <div className="flex items-center bg-white rounded-xl px-2.5 py-1 border border-slate-200 shadow-2xs gap-2">
            <Sliders className="w-3.5 h-3.5 text-slate-500" />
            <span className="text-[11px] font-bold text-slate-600">Fill:</span>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={polygonOpacity}
              onChange={(e) => setPolygonOpacity(parseFloat(e.target.value))}
              className="w-16 accent-pink-600 cursor-pointer"
              title={`Fill Opacity: ${Math.round(polygonOpacity * 100)}%`}
            />
            <span className="font-mono text-[10px] text-slate-500 w-6">{Math.round(polygonOpacity * 100)}%</span>
          </div>

          {/* Toggle Labels */}
          <button
            onClick={() => setShowLabels(!showLabels)}
            className={`px-2.5 py-1 rounded-xl text-[11px] font-bold border transition cursor-pointer ${
              showLabels
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
            }`}
          >
            LPM Labels: {showLabels ? 'ON' : 'OFF'}
          </button>

          {/* Toggle Village Boundary + 100m Buffer */}
          <button
            onClick={() => setShowVillageBoundary(!showVillageBoundary)}
            className={`px-2.5 py-1 rounded-xl text-[11px] font-bold border transition cursor-pointer flex items-center gap-1.5 ${
              showVillageBoundary
                ? 'bg-cyan-900 text-cyan-200 border-cyan-700 shadow-xs'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
            }`}
            title="Toggle outermost village boundary line and +100m buffer zone"
          >
            <span>🛡️ Outer 100m: {showVillageBoundary ? 'ON' : 'OFF'}</span>
          </button>

          {/* Map Navigation Buttons */}
          <div className="flex items-center bg-white rounded-xl p-0.5 border border-slate-200 shadow-2xs">
            <button
              onClick={handleZoomIn}
              className="p-1 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition"
              title="Zoom In"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
            <button
              onClick={handleZoomOut}
              className="p-1 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition"
              title="Zoom Out"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <button
              onClick={handleResetView}
              className="p-1 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition"
              title="Fit to Village Boundary"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <button
              onClick={() => setIsFullscreen(!isFullscreen)}
              className="p-1 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition"
              title={isFullscreen ? "Exit Fullscreen" : "Expand Fullscreen"}
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </div>

      {/* 3. Map Viewport Container */}
      <div className={`relative w-full ${isFullscreen ? 'flex-1 min-h-0' : 'h-[520px]'}`}>
        <div ref={mapContainerRef} className="w-full h-full z-0 bg-slate-950" />

        {/* Search result banner (LPM / Survey No). Details are NOT opened here - only on click. */}
        {searchNote && (
          <div className={`absolute top-4 left-1/2 -translate-x-1/2 z-20 max-w-[60%] flex items-center gap-2 px-3.5 py-2 rounded-xl text-[11px] font-bold shadow-xl border pointer-events-auto ${
            searchNote.kind === 'ok'
              ? 'bg-cyan-950/90 text-cyan-100 border-cyan-500/60'
              : 'bg-rose-950/90 text-rose-100 border-rose-500/60'
          }`}>
            <span>{searchNote.kind === 'ok' ? '🎯' : '⚠️'}</span>
            <span>{searchNote.text}</span>
            <button onClick={clearSearchFocus} className="ml-1 opacity-70 hover:opacity-100 cursor-pointer" title="Dismiss">✕</button>
          </div>
        )}

        {/* Floating Map Legend Overlay */}
        <div className="absolute bottom-5 left-5 z-20 bg-slate-950/85 backdrop-blur-md text-white p-3.5 rounded-2xl border border-slate-800 shadow-2xl max-w-xs space-y-2 pointer-events-auto">
          <div className="text-[11px] font-black uppercase tracking-wider text-slate-300 flex items-center justify-between border-b border-slate-800 pb-1.5">
            <span>🗺️ Cadastral Symbology</span>
            <span className="text-[10px] text-emerald-400 font-mono">LIVE GIS</span>
          </div>
          <div className="space-y-1.5 text-xs">
            {/* Dissolved Village Mass */}
            <div className="flex items-center space-x-2.5">
              <span className="w-4 h-4 rounded bg-emerald-600/70 border-2 border-emerald-400 shadow-xs flex-shrink-0" />
              <div className="leading-tight">
                <div className="font-bold text-emerald-300">Dissolved Extent (Continuous Mass)</div>
                <div className="text-[10px] text-slate-400">Merged polygons without internal borders</div>
              </div>
            </div>
            {/* Poramboke */}
            <div className="flex items-center space-x-2.5">
              <span className="w-4 h-4 rounded bg-pink-500 border border-pink-300 shadow-xs flex-shrink-0" />
              <div className="leading-tight">
                <div className="font-bold text-pink-300">Poramboke Land (Pink)</div>
                <div className="text-[10px] text-slate-400">Govt / Communal Poramboke Land</div>
              </div>
            </div>
            {/* Govt Land Not Allotted */}
            <div className="flex items-center space-x-2.5">
              <span className="w-4 h-4 rounded border-2 border-white bg-pink-500/40 flex-shrink-0" />
              <div className="leading-tight">
                <div className="font-bold text-white">Govt. Land (Not Allotted) - White Border</div>
                <div className="text-[10px] text-slate-400">Land Nature (Sub Category)</div>
              </div>
            </div>
            {/* Govt Land Allotted */}
            <div className="flex items-center space-x-2.5">
              <span className="w-4 h-4 rounded bg-amber-800 border border-amber-500 flex-shrink-0" />
              <div className="leading-tight">
                <div className="font-bold text-amber-300">Govt. Land Allotted / Assigned (Brown)</div>
                <div className="text-[10px] text-slate-400">D-Patta &amp; Assigned in the Year (....)</div>
              </div>
            </div>
            {/* Standard / Patta */}
            <div className="flex items-center space-x-2.5">
              <span className="w-4 h-4 rounded border-2 border-black bg-white/10 flex-shrink-0" />
              <div className="leading-tight">
                <div className="font-bold text-slate-200">Patta / Private (Black Boundary)</div>
                <div className="text-[10px] text-slate-400">Standard cadastral boundary line</div>
              </div>
            </div>
            {/* Outermost Village Boundary & 100m Buffer */}
            <div className="flex items-center space-x-2.5">
              <span className="w-4 h-4 rounded border-2 border-dashed border-cyan-400 bg-cyan-900/30 flex-shrink-0" />
              <div className="leading-tight">
                <div className="font-bold text-cyan-300">Outer 100m Buffer Zone</div>
                <div className="text-[10px] text-slate-400">Restricted Village Perimeter + 100m</div>
              </div>
            </div>
            {/* Village Core Envelope */}
            <div className="flex items-center space-x-2.5">
              <span className="w-4 h-4 rounded border-2 border-dashed border-amber-400 bg-amber-900/20 flex-shrink-0" />
              <div className="leading-tight">
                <div className="font-bold text-amber-300">Village Cadastral Boundary</div>
                <div className="text-[10px] text-slate-400">Outermost Cadastral Parcel Limit</div>
              </div>
            </div>
            {/* Satellite Background */}
            <div className="flex items-center space-x-2.5">
              <span className="w-4 h-4 rounded bg-emerald-950 border border-emerald-500/50 flex-shrink-0 text-center text-[10px] leading-4">🛰️</span>
              <div className="leading-tight">
                <div className="font-semibold text-slate-300">Google Satellite Background</div>
                <div className="text-[10px] text-slate-400">High-resolution ground context</div>
              </div>
            </div>
          </div>
        </div>

        {/* Floating Active Selected Parcel Card (if any parcel is selected) */}
        {selectedItem && (
          <div className="absolute top-4 right-4 z-20 bg-white/95 backdrop-blur-md rounded-2xl p-4 shadow-2xl border border-slate-200 max-w-sm w-full space-y-2 pointer-events-auto">
            <div className="flex items-start justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-black text-slate-900 text-sm">LPM #{selectedItem.lpmNo}</span>
                  <span className={`text-[10px] font-black px-2 py-0.5 rounded-full uppercase ${
                    isPorambokeClassification(selectedItem) 
                      ? 'bg-pink-100 text-pink-800 border border-pink-300' 
                      : 'bg-slate-100 text-slate-800 border border-slate-300'
                  }`}>
                    {isPorambokeClassification(selectedItem) ? '🌸 Poramboke' : '⬛ Standard'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 truncate max-w-[200px]">
                  {selectedItem.dlrPattadarName !== '---' ? selectedItem.dlrPattadarName : 'No DLR Name'}
                </p>
              </div>
              <button
                onClick={() => onSelectItem(null)}
                className="text-slate-400 hover:text-slate-700 text-xs font-bold p-1"
              >
                ✕
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50 p-2 rounded-xl border border-slate-200/80">
              <div>
                <span className="text-[10px] text-slate-500 uppercase font-semibold">SHP Area:</span>
                <div className="font-bold font-mono text-slate-900">{selectedItem.shpArea.toFixed(3)} Ac</div>
              </div>
              <div>
                <span className="text-[10px] text-slate-500 uppercase font-semibold">DLR Extent:</span>
                <div className="font-bold font-mono text-blue-700">{selectedItem.dlrExtent.toFixed(3)} Ac</div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 4. Bottom Coordinate & Status Footer Bar */}
      <div className="bg-slate-900 px-5 py-2.5 text-xs text-slate-400 flex flex-col sm:flex-row sm:items-center justify-between gap-2 font-mono">
        <div className="flex flex-wrap items-center gap-4 text-[11px]">
          <span className="flex items-center gap-1.5 text-slate-300">
            <Crosshair className="w-3.5 h-3.5 text-emerald-400" />
            <span>Cursor Lat/Lng: <strong className="text-white">{cursorCoords ? `${cursorCoords.lat.toFixed(5)}°N, ${cursorCoords.lng.toFixed(5)}°E` : '16.14200°N, 80.55100°E'}</strong></span>
          </span>
          {cursorCoords?.utmX && (
            <span>UTM: <strong className="text-emerald-400">{cursorCoords.utmX}E, {cursorCoords.utmY}N</strong></span>
          )}
          <span>&bull;</span>
          <span>Layer: <strong className="text-white">{shpRecords.length} Loaded Polygons</strong></span>
        </div>
        <div className="text-[10px] text-slate-500">
          GOOGLE_SATELLITE_CADASTRE_V4 &bull; EPSG_AUTOPROJECTED
        </div>
      </div>
    </div>
  );
}

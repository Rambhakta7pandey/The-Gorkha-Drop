import React, { useEffect, useRef, useState } from 'react';
import {
  AdvancedMarker,
  APIProvider,
  Map as GoogleMap,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import type { ArenaPoint, LatLngPoint, NepalRoutePreset } from '../types/game';
import { projectLatLngPathToArena } from '../data/nepalRoutes';

interface RouteTelemetry {
  distanceMeters: number;
  durationMillis: number;
  pointCount: number;
}

interface RouteOverlayProps {
  route: NepalRoutePreset;
  onRoutePathReady: (arenaPoints: ArenaPoint[], telemetry: RouteTelemetry) => void;
}

interface RoutePathPoint {
  lat: (() => number) | number;
  lng: (() => number) | number;
}

interface RoutePolyline {
  setOptions: (opts: { strokeColor?: string; strokeOpacity?: number; strokeWeight?: number }) => void;
  setMap: (map: unknown) => void;
  getMap: () => unknown;
}

interface ComputedRouteResult {
  createPolylines: () => RoutePolyline[];
  viewport?: unknown;
  path?: RoutePathPoint[];
  distanceMeters?: number;
  durationMillis?: number;
}

interface ComputeRoutesResponse {
  routes?: ComputedRouteResult[];
}

interface RoutesLibraryLike {
  Route: {
    computeRoutes: (request: {
      origin: LatLngPoint;
      destination: LatLngPoint;
      intermediates: Array<{ location: LatLngPoint }>;
      travelMode: string;
      fields: string[];
    }) => Promise<ComputeRoutesResponse>;
  };
}

type ComputeRoutesPromise = Promise<ComputeRoutesResponse>;

function serializePoint(p: LatLngPoint): string {
  return `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`;
}

function NepalRouteOverlay({ route, onRoutePathReady }: RouteOverlayProps) {
  const map = useMap();
  const routesLib = useMapsLibrary('routes') as RoutesLibraryLike | null;

  const polylinesRef = useRef<RoutePolyline[]>([]);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<{ key: string; promise: ComputeRoutesPromise } | null>(null);
  const routeRef = useRef(route);
  const onReadyRef = useRef(onRoutePathReady);

  const [telemetry, setTelemetry] = useState<RouteTelemetry | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);

  useEffect(() => {
    routeRef.current = route;
    onReadyRef.current = onRoutePathReady;
  });

  const originKey = serializePoint(route.origin);
  const destKey = serializePoint(route.destination);
  const waypointsKey = route.waypoints.map(serializePoint).join('|');

  useEffect(() => {
    if (!routesLib || !map) return;

    const requestKey = `${route.id}:${originKey}->${waypointsKey}->${destKey}`;
    if (lastFetchedKeyRef.current === requestKey) {
      polylinesRef.current.forEach((p) => {
        if (p.getMap() !== map) p.setMap(map);
      });
      return;
    }

    let cancelled = false;
    let activePromise: ComputeRoutesPromise;

    if (inFlightRef.current?.key === requestKey) {
      activePromise = inFlightRef.current.promise;
    } else {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      setRouteError(null);

      const currentRoute = routeRef.current;
      const request = {
        origin: currentRoute.origin,
        destination: currentRoute.destination,
        intermediates: currentRoute.waypoints.map((wp) => ({ location: wp })),
        travelMode: 'DRIVING',
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
      };

      activePromise = routesLib.Route.computeRoutes(request);
      inFlightRef.current = { key: requestKey, promise: activePromise };
    }

    activePromise
      .then(({ routes }) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;

        if (!routes || routes.length === 0) {
          setRouteError('No Nepal road path returned for this corridor.');
          return;
        }

        const primaryRoute = routes[0];
        const createdPolylines = primaryRoute.createPolylines();
        createdPolylines.forEach((polyline: RoutePolyline) => {
          polyline.setOptions({
            strokeColor: '#f59e0b',
            strokeOpacity: 0.92,
            strokeWeight: 6,
          });
          polyline.setMap(map);
        });
        polylinesRef.current = createdPolylines;

        if (primaryRoute.viewport) {
          map.fitBounds(primaryRoute.viewport as Parameters<typeof map.fitBounds>[0], 48);
        }

        const rawPath: LatLngPoint[] = (primaryRoute.path || []).map((pt: RoutePathPoint) => ({
          lat: typeof pt.lat === 'function' ? pt.lat() : Number(pt.lat),
          lng: typeof pt.lng === 'function' ? pt.lng() : Number(pt.lng),
        }));

        const arenaPoints = projectLatLngPathToArena(
          rawPath.length >= 2
            ? rawPath
            : [
                routeRef.current.origin,
                ...routeRef.current.waypoints,
                routeRef.current.destination,
              ]
        );

        const nextTelemetry: RouteTelemetry = {
          distanceMeters: primaryRoute.distanceMeters ?? 0,
          durationMillis: primaryRoute.durationMillis ?? 0,
          pointCount: rawPath.length,
        };
        setTelemetry(nextTelemetry);
        onReadyRef.current(arenaPoints, nextTelemetry);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;

        const msg = err instanceof Error ? err.message : String(err);
        if (
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('OVER_QUERY_LIMIT') ||
          msg.includes('429')
        ) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        setRouteError('Live route preview unavailable; tactical fallback geometry loaded.');
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, map, route.id, originKey, destKey, waypointsKey]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, []);

  return (
    <>
      <AdvancedMarker position={route.origin} title={route.landmarkNames[0] || 'Drop Start'}>
        <Pin background="#f59e0b" borderColor="#78350f" glyphColor="#0b0f14" scale={1.15}>
          S
        </Pin>
      </AdvancedMarker>
      {route.waypoints.map((wp, idx) => (
        <AdvancedMarker
          key={`${route.id}_wp_${idx}`}
          position={wp}
          title={route.landmarkNames[idx + 1] || `Checkpoint ${idx + 1}`}
        >
          <Pin background="#06b6d4" borderColor="#0e7490" glyphColor="#0b0f14" scale={0.95}>
            {idx + 1}
          </Pin>
        </AdvancedMarker>
      ))}
      <AdvancedMarker
        position={route.destination}
        title={route.landmarkNames[route.landmarkNames.length - 1] || 'Final Zone'}
      >
        <Pin background="#ef4444" borderColor="#7f1d1d" glyphColor="#ffffff" scale={1.15}>
          F
        </Pin>
      </AdvancedMarker>

      {telemetry && (
        <div className="pointer-events-none absolute bottom-3 left-3 z-10 rounded-lg border border-white/10 bg-[#0b0f14]/90 px-3 py-2 text-xs text-slate-200 shadow-lg">
          <div className="font-semibold text-amber-400">{route.nameNp}</div>
          <div className="mt-0.5 flex items-center gap-2 font-mono-num text-[11px] text-slate-300">
            <span>{(telemetry.distanceMeters / 1000).toFixed(2)} km</span>
            <span>·</span>
            <span>{Math.max(1, Math.round(telemetry.durationMillis / 60000))} min route</span>
            <span>·</span>
            <span>{telemetry.pointCount} road nodes</span>
          </div>
        </div>
      )}

      {routeError && (
        <div className="pointer-events-none absolute bottom-3 left-3 z-10 rounded-lg border border-amber-500/30 bg-[#0b0f14]/90 px-3 py-1.5 text-xs text-amber-300">
          {routeError}
        </div>
      )}
    </>
  );
}

interface NepalRouteMapProps {
  route: NepalRoutePreset;
  onRoutePathReady: (arenaPoints: ArenaPoint[], telemetry: RouteTelemetry) => void;
  className?: string;
}

export const NepalRouteMap: React.FC<NepalRouteMapProps> = ({
  route,
  onRoutePathReady,
  className = '',
}) => {
  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;

  if (!apiKey) {
    return (
      <div
        className={`flex items-center justify-center rounded-xl border border-white/10 bg-[#121820] p-6 text-sm text-slate-400 ${className}`}
      >
        Google Maps API key not configured.
      </div>
    );
  }

  return (
    <div className={`relative overflow-hidden rounded-xl border border-white/10 bg-[#121820] ${className}`}>
      <APIProvider apiKey={apiKey} libraries={['routes', 'marker']} language="en" region="NP">
        <GoogleMap
          mapId="DEMO_MAP_ID"
          defaultCenter={route.origin}
          defaultZoom={13}
          gestureHandling="greedy"
          disableDefaultUI={false}
          streetViewControl={false}
          mapTypeControl={true}
          internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
          style={{ width: '100%', height: '100%' }}
        >
          <NepalRouteOverlay route={route} onRoutePathReady={onRoutePathReady} />
        </GoogleMap>
      </APIProvider>
    </div>
  );
};

import { useEffect, useState } from 'react';
import { resolveStaticAssetUrl } from '../../lib/runtimeMode';

export interface TracedVectorPath {
  d: string;
  fill: string;
  fillOpacity?: number;
  stroke?: string;
  strokeWidth?: number;
}

export interface TracedVectorCircle {
  cx: number;
  cy: number;
  r: number;
  fill: string;
  stroke?: string;
  strokeWidth?: number;
}

export interface TracedVectorMap {
  bg: string | null;
  paths: TracedVectorPath[];
  circles?: TracedVectorCircle[];
}

const mapCache = new Map<string, TracedVectorMap>();
const inflightRequests = new Map<string, Promise<TracedVectorMap | null>>();

async function loadTracedMap(mapName: string): Promise<TracedVectorMap | null> {
  const cached = mapCache.get(mapName);
  if (cached) return cached;

  const existing = inflightRequests.get(mapName);
  if (existing) return existing;

  const baseUrl = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
  const promise = fetch(resolveStaticAssetUrl(`maps/${mapName}.json`, baseUrl))
    .then(async (res) => {
      if (!res.ok) return null;
      const data = (await res.json()) as TracedVectorMap;
      if (data && Array.isArray(data.paths)) {
        mapCache.set(mapName, data);
        return data;
      }
      return null;
    })
    .catch(() => null)
    .finally(() => {
      inflightRequests.delete(mapName);
    });

  inflightRequests.set(mapName, promise);
  return promise;
}

export function useTracedVectorMap(mapName: string | null): TracedVectorMap | null {
  const [data, setData] = useState<TracedVectorMap | null>(() =>
    mapName ? mapCache.get(mapName) ?? null : null
  );

  useEffect(() => {
    if (!mapName) {
      setData(null);
      return;
    }
    const cached = mapCache.get(mapName);
    if (cached) {
      setData(cached);
      return;
    }

    let cancelled = false;
    loadTracedMap(mapName).then((loaded) => {
      if (!cancelled) setData(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [mapName]);

  return data;
}

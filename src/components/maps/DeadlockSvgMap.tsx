import type { LiveMapZiplinePath } from '../../lib/types';
import { useTracedVectorMap } from './tracedMapLoader';

export type DeadlockSvgLayer = 'surface' | 'mid_tunnels' | 'underground';

interface DeadlockSvgMapLayerProps {
  activeLayer: DeadlockSvgLayer;
  showGrid?: boolean;
  ziplinePaths?: LiveMapZiplinePath[];
}

/**
 * Clean, noise-free Deadlock Midtown ("Cursed Apple") vector map (viewBox 0 0 100 100)
 * reconstructed from Valve's official Build 6711+ minimap PNGs with architectural
 * orthogonal & 45-degree edge snapping so every building, courtyard, and corridor
 * stays razor-sharp at 1x-4x zoom with authentic Midtown colors and zero glow/fog.
 */
export function DeadlockSvgMapLayer({
  activeLayer,
  showGrid = false,
  ziplinePaths = [],
}: DeadlockSvgMapLayerProps) {
  const surfaceMap = useTracedVectorMap('deadlock-surface');
  const midTunnelsMap = useTracedVectorMap(
    activeLayer === 'mid_tunnels' ? 'deadlock-mid-tunnels' : null
  );
  const undergroundMap = useTracedVectorMap(
    activeLayer === 'underground' ? 'deadlock-underground' : null
  );

  return (
    <g id="deadlock-svg-map-layer" className="select-none">
      <defs>
        <pattern id="dl-tactical-grid" width="10" height="10" patternUnits="userSpaceOnUse">
          <path
            d="M 10 0 L 0 0 0 10"
            fill="none"
            stroke="#CBD5E1"
            strokeOpacity="0.16"
            strokeWidth="0.18"
          />
        </pattern>
      </defs>

      {/* Authentic Warm Charcoal Midtown Canvas */}
      <rect x="0" y="0" width="100" height="100" fill={surfaceMap?.bg ?? '#121519'} />

      {/* 1. Architectural Orthogonal/45-deg Snapped Midtown Streets & Buildings */}
      {surfaceMap && (
        <g shapeRendering="geometricPrecision">
          {surfaceMap.paths.map((p, idx) => (
            <path
              key={`dl-surf-${idx}`}
              d={p.d}
              fill={p.fill}
              fillOpacity={p.fillOpacity ?? 1}
              fillRule="evenodd"
              stroke={p.stroke}
              strokeWidth={p.strokeWidth}
              strokeLinejoin="miter"
            />
          ))}
        </g>
      )}

      {/* 2. Live Valve Zipline Transit Rails (York Yellow / Broadway Blue / Greenwich Green) */}
      {ziplinePaths.length > 0 && (
        <g
          fill="none"
          strokeOpacity={activeLayer === 'surface' ? 0.82 : 0.28}
          strokeWidth="0.62"
          strokeLinecap="round"
          strokeLinejoin="round"
          pointerEvents="none"
        >
          {ziplinePaths.map((z) => (
            <polyline key={z.id} points={z.points} stroke={z.color} />
          ))}
        </g>
      )}

      {/* 3. Crisp Orthogonal-Snapped Mid Tunnels Overlay (Solid Sky-Blue, Zero Glow/Fog) */}
      {activeLayer === 'mid_tunnels' && (
        <g id="dl-mid-tunnels-vector" pointerEvents="none">
          <rect x="0" y="0" width="100" height="100" fill="#070B12" fillOpacity="0.32" />
          {midTunnelsMap && (
            <g shapeRendering="geometricPrecision">
              {midTunnelsMap.paths.map((p, idx) => (
                <path
                  key={`dl-mid-${idx}`}
                  d={p.d}
                  fill={p.fill}
                  fillOpacity={p.fillOpacity ?? 0.86}
                  fillRule="evenodd"
                  stroke={p.stroke}
                  strokeWidth={p.strokeWidth}
                  strokeLinejoin="miter"
                />
              ))}
            </g>
          )}
        </g>
      )}

      {/* 4. Crisp Orthogonal-Snapped Underground Rat Tunnels Overlay (Solid Cobalt-Blue, Zero Glow/Fog) */}
      {activeLayer === 'underground' && (
        <g id="dl-underground-vector" pointerEvents="none">
          <rect x="0" y="0" width="100" height="100" fill="#070B12" fillOpacity="0.36" />
          {undergroundMap && (
            <g shapeRendering="geometricPrecision">
              {undergroundMap.paths.map((p, idx) => (
                <path
                  key={`dl-und-${idx}`}
                  d={p.d}
                  fill={p.fill}
                  fillOpacity={p.fillOpacity ?? 0.86}
                  fillRule="evenodd"
                  stroke={p.stroke}
                  strokeWidth={p.strokeWidth}
                  strokeLinejoin="miter"
                />
              ))}
            </g>
          )}
        </g>
      )}

      {/* Optional Crisp Tactical Coordinate Grid */}
      {showGrid && (
        <g pointerEvents="none">
          <rect x="0" y="0" width="100" height="100" fill="url(#dl-tactical-grid)" />
          {[10, 20, 30, 40, 50, 60, 70, 80, 90].map((v) => (
            <g key={v}>
              <text
                x={v}
                y="2.7"
                textAnchor="middle"
                fontSize="1.5"
                fontFamily="monospace"
                fill="#E2E8F0"
                fillOpacity="0.58"
              >
                {v}
              </text>
              <text
                x="1.6"
                y={v + 0.5}
                textAnchor="start"
                fontSize="1.5"
                fontFamily="monospace"
                fill="#E2E8F0"
                fillOpacity="0.58"
              >
                {v}
              </text>
            </g>
          ))}
        </g>
      )}
    </g>
  );
}

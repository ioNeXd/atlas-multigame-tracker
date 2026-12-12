import type { LiveMapZiplinePath } from '../../lib/types';
import { useTracedVectorMap } from './tracedMapLoader';

export type DeadlockSvgLayer = 'surface' | 'mid_tunnels' | 'underground';

interface DeadlockSvgMapLayerProps {
  activeLayer: DeadlockSvgLayer;
  showGrid?: boolean;
  ziplinePaths?: LiveMapZiplinePath[];
}

/**
 * High-fidelity vector Deadlock Midtown ("Cursed Apple") map traced directly from
 * Valve's official Build 6711+ minimap PNGs (surface, mid tunnels & underground rat tunnels)
 * into native inline SVG paths (viewBox 0 0 100 100).
 * Crisp architectural geometry with zero raster blur at 1x-4x zoom and zero glow/fog on tunnels.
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

      {/* Dark Tactical Canvas */}
      <rect x="0" y="0" width="100" height="100" fill={surfaceMap?.bg ?? '#0B1018'} />

      {/* 1. Official Valve Midtown Surface Footprint (traced from minimap_midtown_mid.png) */}
      {surfaceMap ? (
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
      ) : (
        <image
          href="/maps/deadlock-surface.svg"
          x="0"
          y="0"
          width="100"
          height="100"
          preserveAspectRatio="none"
        />
      )}

      {/* 2. Live Valve Zipline Transit Rails (York Yellow / Broadway Blue / Greenwich Green) */}
      {ziplinePaths.length > 0 && (
        <g
          fill="none"
          strokeOpacity={activeLayer === 'surface' ? 0.78 : 0.28}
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

      {/* 3. Official Mid Tunnels Vector Overlay (traced from minimap_midtown_mid_tunnels.png, solid sky-blue, zero glow/fog) */}
      {activeLayer === 'mid_tunnels' && (
        <g id="dl-mid-tunnels-vector" pointerEvents="none">
          <rect x="0" y="0" width="100" height="100" fill="#070B12" fillOpacity="0.32" />
          {midTunnelsMap ? (
            <g shapeRendering="geometricPrecision">
              {midTunnelsMap.paths.map((p, idx) => (
                <path
                  key={`dl-mid-${idx}`}
                  d={p.d}
                  fill={p.fill}
                  fillOpacity={p.fillOpacity ?? 0.76}
                  fillRule="evenodd"
                  stroke={p.stroke}
                  strokeWidth={p.strokeWidth}
                  strokeLinejoin="miter"
                />
              ))}
            </g>
          ) : (
            <image
              href="/maps/deadlock-mid-tunnels.svg"
              x="0"
              y="0"
              width="100"
              height="100"
              preserveAspectRatio="none"
            />
          )}
        </g>
      )}

      {/* 4. Official Underground Rat Tunnels Vector Overlay (traced from minimap_midtown_rat_tunnels.png, solid cobalt-blue, zero glow/fog) */}
      {activeLayer === 'underground' && (
        <g id="dl-underground-vector" pointerEvents="none">
          <rect x="0" y="0" width="100" height="100" fill="#070B12" fillOpacity="0.36" />
          {undergroundMap ? (
            <g shapeRendering="geometricPrecision">
              {undergroundMap.paths.map((p, idx) => (
                <path
                  key={`dl-und-${idx}`}
                  d={p.d}
                  fill={p.fill}
                  fillOpacity={p.fillOpacity ?? 0.76}
                  fillRule="evenodd"
                  stroke={p.stroke}
                  strokeWidth={p.strokeWidth}
                  strokeLinejoin="miter"
                />
              ))}
            </g>
          ) : (
            <image
              href="/maps/deadlock-underground.svg"
              x="0"
              y="0"
              width="100"
              height="100"
              preserveAspectRatio="none"
            />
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

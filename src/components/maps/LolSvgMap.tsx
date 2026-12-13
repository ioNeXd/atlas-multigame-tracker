import { useTracedVectorMap } from './tracedMapLoader';

interface LolSvgMapLayerProps {
  showGrid?: boolean;
}

/**
 * Clean, noise-free Summoner's Rift vector map (viewBox 0 0 100 100) reconstructed
 * from Riot Games' official Data Dragon map11.png using semantic region separation,
 * smooth Cubic Bezier curve fitting, and exact geometric fountain circles.
 * Preserves official Riot colors (#919A6F terrain, #0F7B9B river, #5F808A/#7698A2 bases)
 * with zero raster blur or jagged quantization noise at any zoom level (1x - 4x).
 */
export function LolSvgMapLayer({ showGrid = false }: LolSvgMapLayerProps) {
  const tracedMap = useTracedVectorMap('lol-rift');

  return (
    <g id="lol-svg-map-layer" className="select-none">
      <defs>
        <pattern id="lol-tactical-grid" width="10" height="10" patternUnits="userSpaceOnUse">
          <path
            d="M 10 0 L 0 0 0 10"
            fill="none"
            stroke="#CBD5E1"
            strokeOpacity="0.16"
            strokeWidth="0.18"
          />
        </pattern>
      </defs>

      {/* Base dark Rift terrain walls */}
      <rect x="0" y="0" width="100" height="100" fill={tracedMap?.bg ?? '#070B0E'} />

      {/* Smooth Cubic Bezier semantic layers + exact geometric spawn fountains */}
      {tracedMap && (
        <g shapeRendering="geometricPrecision">
          {tracedMap.paths.map((p, idx) => (
            <path
              key={`lol-p-${idx}`}
              d={p.d}
              fill={p.fill}
              fillOpacity={p.fillOpacity ?? 1}
              fillRule="evenodd"
              stroke={p.stroke}
              strokeWidth={p.strokeWidth}
              strokeLinejoin="round"
            />
          ))}
          {(tracedMap.circles ?? []).map((c, idx) => (
            <circle
              key={`lol-c-${idx}`}
              cx={c.cx}
              cy={c.cy}
              r={c.r}
              fill={c.fill}
              stroke={c.stroke}
              strokeWidth={c.strokeWidth}
            />
          ))}
        </g>
      )}

      {/* Optional Crisp Tactical Coordinate Grid */}
      {showGrid && (
        <g pointerEvents="none">
          <rect x="0" y="0" width="100" height="100" fill="url(#lol-tactical-grid)" />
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

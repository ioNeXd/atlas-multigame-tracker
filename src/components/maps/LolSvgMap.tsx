import { useTracedVectorMap } from './tracedMapLoader';

interface LolSvgMapLayerProps {
  showGrid?: boolean;
}

/**
 * High-fidelity vector Summoner's Rift traced directly from Riot Games' official
 * Data Dragon map11.png into native inline SVG paths (viewBox 0 0 100 100).
 * Coordinates align 1:1 with Riot's 14870x14870 coordinate space with zero blur
 * at any zoom level (1x - 4x).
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

      {/* Base dark canvas */}
      <rect x="0" y="0" width="100" height="100" fill={tracedMap?.bg ?? '#090E14'} />

      {/* Native inline traced vector layers from Riot map11.png (0% blur at 4x zoom) */}
      {tracedMap ? (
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
        </g>
      ) : (
        <image
          href="/maps/lol-rift.svg"
          x="0"
          y="0"
          width="100"
          height="100"
          preserveAspectRatio="none"
        />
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

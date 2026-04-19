/**
 * Lightweight SVG charts. No runtime chart library — under 100 lines
 * each and sized for inline dashboard use.
 */

function range(arr, key = 'y') {
  const vals = arr.map((p) => Number(typeof key === 'function' ? key(p) : p[key])).filter((v) => Number.isFinite(v));
  if (vals.length === 0) return { min: 0, max: 1 };
  return { min: Math.min(...vals), max: Math.max(...vals) };
}

/**
 * Line chart. `data` is an array; `yKey` selects the y value, `xKey`
 * selects the x (defaults to array index). Optional `goalY` draws a
 * horizontal reference line.
 */
export function SparkLine({
  data,
  yKey = 'weightKg',
  xKey = null,
  height = 140,
  accent = '#F0B840',
  goalY = null,
  showDots = true,
  showArea = true
}) {
  if (!data || data.length === 0) {
    return (
      <div className="w-full bg-bg-raised border border-border-subtle rounded-lg flex items-center justify-center text-text-muted text-sm"
           style={{ height }}>
        no data yet
      </div>
    );
  }
  const pad = { l: 32, r: 12, t: 12, b: 20 };
  const w = 600;
  const h = height;
  const { min, max } = range(data, yKey);
  let yMin = min, yMax = max;
  if (goalY != null) {
    yMin = Math.min(yMin, goalY);
    yMax = Math.max(yMax, goalY);
  }
  const span = yMax - yMin || 1;
  const plotH = h - pad.t - pad.b;
  const plotW = w - pad.l - pad.r;

  const xs = data.map((_, i) => {
    if (!xKey) return pad.l + (data.length === 1 ? plotW / 2 : (i / (data.length - 1)) * plotW);
    const xv = Number(typeof xKey === 'function' ? xKey(data[i]) : data[i][xKey]);
    return pad.l + ((xv - Number(typeof xKey === 'function' ? xKey(data[0]) : data[0][xKey])) /
      (Number(typeof xKey === 'function' ? xKey(data[data.length-1]) : data[data.length-1][xKey]) -
       Number(typeof xKey === 'function' ? xKey(data[0]) : data[0][xKey]) || 1)) * plotW;
  });
  const ys = data.map((p) => {
    const v = Number(typeof yKey === 'function' ? yKey(p) : p[yKey]);
    return pad.t + (1 - (v - yMin) / span) * plotH;
  });

  const linePath = xs.map((x, i) => (i === 0 ? `M ${x} ${ys[i]}` : `L ${x} ${ys[i]}`)).join(' ');
  const areaPath = `${linePath} L ${xs[xs.length - 1]} ${pad.t + plotH} L ${xs[0]} ${pad.t + plotH} Z`;
  const goalPx = goalY != null ? pad.t + (1 - (goalY - yMin) / span) * plotH : null;

  // Y-axis labels (min, max, optionally goal)
  const labels = [
    { v: yMax, y: pad.t },
    { v: yMin, y: pad.t + plotH }
  ];

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full" preserveAspectRatio="none">
      {/* gridlines */}
      <line x1={pad.l} x2={w - pad.r} y1={pad.t} y2={pad.t}
            stroke="#30363D" strokeOpacity="0.3" strokeWidth="0.5"/>
      <line x1={pad.l} x2={w - pad.r} y1={pad.t + plotH} y2={pad.t + plotH}
            stroke="#30363D" strokeOpacity="0.5" strokeWidth="0.5"/>
      {/* goal line */}
      {goalPx != null && (
        <g>
          <line x1={pad.l} x2={w - pad.r} y1={goalPx} y2={goalPx}
                stroke="#4DB870" strokeDasharray="4 4" strokeWidth="1"/>
          <text x={w - pad.r} y={goalPx - 4} textAnchor="end" fontSize="11" fill="#4DB870">
            goal {goalY.toFixed(1)}
          </text>
        </g>
      )}
      {/* y labels */}
      {labels.map((l, i) => (
        <text key={i} x={pad.l - 6} y={l.y + 4} textAnchor="end" fontSize="11" fill="#8B949E">
          {l.v.toFixed(1)}
        </text>
      ))}
      {/* area */}
      {showArea && (
        <path d={areaPath} fill={accent} fillOpacity="0.1"/>
      )}
      {/* line */}
      <path d={linePath} fill="none" stroke={accent} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
      {/* dots */}
      {showDots && xs.map((x, i) => (
        <circle key={i} cx={x} cy={ys[i]} r="2.5" fill={accent}/>
      ))}
    </svg>
  );
}

/**
 * Vertical bar chart for weekly totals.
 * `data`: array of { label, value }
 */
export function SparkBars({ data, height = 140, accent = '#F0B840', valueFormatter = (v) => v }) {
  if (!data || data.length === 0) {
    return (
      <div className="w-full bg-bg-raised border border-border-subtle rounded-lg flex items-center justify-center text-text-muted text-sm"
           style={{ height }}>
        no data yet
      </div>
    );
  }
  const w = 600;
  const h = height;
  const pad = { l: 8, r: 8, t: 16, b: 24 };
  const plotW = w - pad.l - pad.r;
  const plotH = h - pad.t - pad.b;
  const max = Math.max(1, ...data.map((d) => Number(d.value) || 0));
  const barGap = 6;
  const barW = (plotW - barGap * (data.length - 1)) / data.length;

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full" preserveAspectRatio="none">
      {data.map((d, i) => {
        const v = Number(d.value) || 0;
        const bh = (v / max) * plotH;
        const x = pad.l + i * (barW + barGap);
        const y = pad.t + plotH - bh;
        return (
          <g key={i}>
            <rect x={x} y={y} width={barW} height={bh}
                  fill={v > 0 ? accent : '#30363D'}
                  fillOpacity={v > 0 ? 1 : 0.3}
                  rx="3"/>
            {v > 0 && (
              <text x={x + barW / 2} y={y - 4} textAnchor="middle" fontSize="11" fill="#E6EDF3">
                {valueFormatter(v)}
              </text>
            )}
            <text x={x + barW / 2} y={h - 6} textAnchor="middle" fontSize="10" fill="#8B949E">
              {d.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

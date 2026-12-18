import { MRT_LINE_META, type MrtLineFilter } from '../map/constants';

interface MrtLegendBarProps {
  activeFilter: MrtLineFilter;
  onSelectFilter: (filter: MrtLineFilter) => void;
}

export function MrtLegendBar({
  activeFilter,
  onSelectFilter,
}: MrtLegendBarProps) {
  return (
    <div className="pointer-events-auto fixed bottom-4 left-1/2 -translate-x-1/2 z-20 cp-panel cp-chamfer px-3 py-1.5 flex items-center gap-1 max-w-[95vw] overflow-x-auto cp-scroll">
      <button
        type="button"
        onClick={() => onSelectFilter('ALL')}
        className="px-2 py-1 font-mono-tech text-[10px] tracking-widest uppercase border transition-colors duration-150 cursor-pointer shrink-0"
        style={{
          backgroundColor:
            activeFilter === 'ALL' ? 'rgba(255,255,255,0.1)' : 'transparent',
          borderColor:
            activeFilter === 'ALL'
              ? 'var(--hud-accent-2)'
              : 'rgba(255,255,255,0.08)',
          color:
            activeFilter === 'ALL' ? 'var(--hud-text)' : 'var(--hud-muted)',
        }}
      >
        ALL LINES
      </button>

      {MRT_LINE_META.map((line) => {
        const active = activeFilter === line.code;
        return (
          <button
            key={line.code}
            type="button"
            onClick={() => onSelectFilter(active ? 'ALL' : line.code)}
            title={`${line.fullName} (${line.code})`}
            className="px-2 py-1 font-mono-tech text-[10px] tracking-wider uppercase border transition-colors duration-150 flex items-center gap-1.5 cursor-pointer shrink-0"
            style={{
              backgroundColor: active ? 'rgba(255,255,255,0.09)' : 'transparent',
              borderColor: active ? line.color : 'rgba(255,255,255,0.08)',
              color: active ? '#f0f7fc' : 'var(--hud-muted)',
            }}
          >
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{
                backgroundColor: line.color,
                boxShadow: active ? `0 0 6px ${line.color}` : 'none',
              }}
            />
            <span>{line.label}</span>
          </button>
        );
      })}
    </div>
  );
}

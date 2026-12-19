import type { ReactNode } from 'react';
import { Navigation, Radio } from 'lucide-react';
import {
  DATATERMS,
  type DatatermCategory,
  type DatatermPreset,
  type LayerVisibilityState,
  type MapMode,
} from '../map/constants';

const DATATERM_GROUPS: Array<{ key: DatatermCategory; label: string }> = [
  { key: 'PERSONAL', label: 'PERSONAL' },
  { key: 'LANDMARKS', label: 'LANDMARKS' },
  { key: 'DISTRICTS', label: 'DISTRICTS' },
  { key: 'NATURE', label: 'NATURE & GRID' },
];

interface FilterDrawerProps {
  isOpen: boolean;
  mapMode: MapMode;
  layers: LayerVisibilityState;
  onToggleLayer: (key: keyof LayerVisibilityState) => void;
  activeDatatermId: string | null;
  onSelectDataterm: (preset: DatatermPreset) => void;
  netcamCount: number;
  incidentCount: number;
  ltaConnected: boolean;
  ltaConfigured: boolean;
  weatherSlot?: ReactNode;
}

const LAYER_CONTROLS: Array<{
  key: keyof LayerVisibilityState;
  label: string;
  tag: string;
}> = [
  { key: 'buildings3d', label: '3D STRUCTURES', tag: 'GPU' },
  { key: 'elevatedHighways', label: '3D HIGHWAYS', tag: 'VIADUCT' },
  { key: 'trafficPulse', label: 'TRAFFIC PULSE', tag: 'FLOW' },
  { key: 'cyberRoads', label: 'STREET GRID', tag: 'LANE' },
  { key: 'bioHex', label: 'BIO-HEX GREENERY', tag: 'HEX' },
  { key: 'sectorLabels', label: 'SECTOR LABELS', tag: 'HUD' },
  { key: 'weatherClouds', label: '3D WEATHER CLOUDS', tag: 'RADAR' },
  { key: 'cyberRain', label: 'CYBER-RAIN', tag: 'PRECIP' },
  { key: 'netcamCctv', label: 'NETCAM CCTV', tag: 'LIVE' },
  { key: 'trafficIncidents', label: 'LTA INCIDENTS', tag: 'PROXY' },
];

export function FilterDrawer({
  isOpen,
  mapMode,
  layers,
  onToggleLayer,
  activeDatatermId,
  onSelectDataterm,
  netcamCount,
  incidentCount,
  ltaConnected,
  ltaConfigured,
  weatherSlot,
}: FilterDrawerProps) {
  return (
    <aside
      className={`fixed top-14 left-3 sm:left-4 bottom-4 z-20 w-56 sm:w-64 flex flex-col gap-2 pointer-events-none transition-all duration-200 ease-out ${
        isOpen ? 'opacity-100 translate-x-0' : 'opacity-0 -translate-x-4'
      }`}
      aria-hidden={!isOpen}
    >
      {/* FILTER: CUSTOM */}
      <section
        className={`${
          isOpen ? 'pointer-events-auto' : 'pointer-events-none'
        } cp-panel flex flex-col overflow-hidden`}
      >
        <div className="flex items-center justify-between px-3 py-1.5 border-b border-white/10">
          <div className="flex items-center gap-2">
            <Radio
              className="w-3.5 h-3.5"
              style={{ color: 'var(--hud-accent)' }}
            />
            <span
              className="font-mono-tech text-[11px] tracking-[0.16em] uppercase"
              style={{ color: 'var(--hud-text)' }}
            >
              FILTER: CUSTOM
            </span>
          </div>
          <span
            className="font-mono-tech text-[10px]"
            style={{
              color:
                mapMode === 'mrt' ? 'var(--hud-accent-2)' : 'var(--hud-muted)',
            }}
          >
            {mapMode === 'mrt' ? 'DIMMED · MRT' : 'SG ONLY'}
          </span>
        </div>

        <div className="p-1.5 flex flex-col gap-0.5">
          {LAYER_CONTROLS.map((ctrl) => {
            const active = layers[ctrl.key];
            return (
              <button
                key={ctrl.key}
                type="button"
                onClick={() => onToggleLayer(ctrl.key)}
                className="w-full flex items-center justify-between px-2 py-1 text-left text-xs tracking-wider uppercase transition-colors duration-150 border cursor-pointer"
                style={{
                  backgroundColor: active
                    ? 'rgba(255,255,255,0.05)'
                    : 'transparent',
                  borderColor: active ? 'var(--hud-border)' : 'transparent',
                  color: active ? 'var(--hud-text)' : 'var(--hud-muted)',
                  opacity: mapMode === 'mrt' ? 0.58 : 1,
                }}
              >
                <span className="flex items-center gap-2 font-semibold">
                  <span
                    className="w-1.5 h-1.5 border transition-colors duration-150"
                    style={{
                      backgroundColor: active
                        ? 'var(--hud-accent-2)'
                        : 'transparent',
                      borderColor: active
                        ? 'var(--hud-accent-2)'
                        : 'var(--hud-muted)',
                    }}
                  />
                  {ctrl.label}
                </span>
                <span
                  className="font-mono-tech text-[10px]"
                  style={{ color: 'var(--hud-muted)' }}
                >
                  {ctrl.tag}
                </span>
              </button>
            );
          })}
        </div>

        <div className="px-3 py-1.5 border-t border-white/10 flex items-center justify-between font-mono-tech text-[9px] tracking-wider uppercase">
          <span style={{ color: 'var(--hud-muted)' }}>
            NETCAM <span style={{ color: 'var(--hud-accent-2)' }}>{netcamCount}</span>
          </span>
          <span
            style={{
              color: ltaConnected
                ? '#6fd69b'
                : ltaConfigured
                  ? '#f5a31a'
                  : 'var(--hud-muted)',
            }}
          >
            {ltaConnected
              ? `LTA LIVE · ${incidentCount}`
              : ltaConfigured
                ? 'LTA RETRY'
                : 'LTA STANDBY'}
          </span>
        </div>
      </section>

      {/* DATATERMS: Fast-Travel Singapore Presets */}
      <section
        className={`${
          isOpen ? 'pointer-events-auto' : 'pointer-events-none'
        } cp-panel flex-1 min-h-[120px] flex flex-col overflow-hidden`}
      >
        <div className="flex items-center justify-between px-3 py-1.5 border-b border-white/10">
          <div className="flex items-center gap-2">
            <Navigation
              className="w-3.5 h-3.5"
              style={{ color: 'var(--hud-accent-2)' }}
            />
            <span
              className="font-mono-tech text-[11px] tracking-[0.16em] uppercase"
              style={{ color: 'var(--hud-text)' }}
            >
              DATATERMS // JUMP
            </span>
          </div>
          <span
            className="font-mono-tech text-[10px]"
            style={{ color: 'var(--hud-muted)' }}
          >
            {DATATERMS.length}
          </span>
        </div>

        <div className="p-1.5 flex-1 overflow-y-auto cp-scroll flex flex-col gap-1.5">
          {DATATERM_GROUPS.map((grp) => {
            const items = DATATERMS.filter((p) => p.category === grp.key);
            if (items.length === 0) return null;
            return (
              <div key={grp.key} className="flex flex-col gap-0.5">
                <div
                  className="px-2 pt-0.5 pb-0.5 font-mono-tech text-[9px] tracking-[0.18em] uppercase border-b border-white/10"
                  style={{
                    color:
                      grp.key === 'PERSONAL'
                        ? 'var(--hud-accent-2)'
                        : 'var(--hud-muted)',
                  }}
                >
                  {grp.label}
                </div>
                {items.map((preset) => {
                  const isActive = activeDatatermId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => onSelectDataterm(preset)}
                      className="w-full flex items-center justify-between px-2 py-1 text-left text-xs tracking-wider uppercase transition-colors duration-150 border cursor-pointer"
                      style={{
                        backgroundColor: isActive
                          ? 'rgba(255,255,255,0.07)'
                          : 'transparent',
                        borderColor: isActive ? 'var(--hud-accent)' : 'transparent',
                        color: isActive ? 'var(--hud-text)' : 'var(--hud-muted)',
                      }}
                    >
                      <span className="font-semibold truncate">{preset.label}</span>
                      <span
                        className="font-mono-tech text-[10px] ml-2 shrink-0"
                        style={{ color: 'var(--hud-accent-2)' }}
                      >
                        {preset.code}
                      </span>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </section>

      {weatherSlot && (
        <div
          className={
            isOpen
              ? 'pointer-events-auto shrink-0'
              : 'pointer-events-none shrink-0'
          }
        >
          {weatherSlot}
        </div>
      )}
    </aside>
  );
}

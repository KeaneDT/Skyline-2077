import type { ReactNode } from 'react';
import {
  Anchor,
  Building,
  Building2,
  Compass,
  Dumbbell,
  FerrisWheel,
  Globe,
  GraduationCap,
  Home,
  Landmark,
  MapPin,
  Navigation,
  Palmtree,
  PawPrint,
  Plane,
  Radio,
  ShoppingBag,
  Sparkles,
  TreePine,
  Trophy,
  Waves,
  type LucideIcon,
} from 'lucide-react';
import {
  DATATERMS,
  type DatatermCategory,
  type DatatermPreset,
  type LayerVisibilityState,
  type MapMode,
} from '../map/constants';

const DATATERM_GROUPS: Array<{
  key: DatatermCategory;
  label: string;
  colsClass: string;
}> = [
  { key: 'PERSONAL', label: 'PERSONAL', colsClass: 'grid-cols-3' },
  { key: 'LANDMARKS', label: 'LANDMARKS', colsClass: 'grid-cols-3' },
  { key: 'DISTRICTS', label: 'DISTRICTS', colsClass: 'grid-cols-4' },
  { key: 'NATURE', label: 'NATURE & COAST', colsClass: 'grid-cols-4' },
];

const DATATERM_ICONS: Record<string, LucideIcon> = {
  home: Home,
  campus: GraduationCap,
  gym: Dumbbell,
  cbd: Building2,
  gardens: FerrisWheel,
  barrage: Waves,
  stadium: Trophy,
  airport: Plane,
  theme: Sparkles,
  shopping: ShoppingBag,
  heritage: Landmark,
  hub: Building,
  district: Compass,
  zoo: PawPrint,
  forest: TreePine,
  coast: Palmtree,
  marina: Anchor,
  globe: Globe,
};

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
  title: string;
}> = [
  { key: 'buildings3d', label: '3D BLDGS', title: '3D Structures (GPU)' },
  { key: 'elevatedHighways', label: 'HIGHWAYS', title: '3D Elevated Highways & Viaducts' },
  { key: 'trafficPulse', label: 'TRAFFIC', title: 'Animated Traffic Flow Pulses' },
  { key: 'cyberRoads', label: 'STREETS', title: 'Street Grid Lanes' },
  { key: 'bioHex', label: 'BIO-HEX', title: 'Bio-Hex Greenery Canopy' },
  { key: 'sectorLabels', label: 'SECTORS', title: 'Planning Area Sector Labels' },
  { key: 'weatherClouds', label: 'CLOUDS', title: 'Live 3D Volumetric Weather Clouds' },
  { key: 'cyberRain', label: 'RAIN', title: 'Localized 3D Cyber-Rain' },
  { key: 'netcamCctv', label: 'NETCAM', title: 'Live Expressway CCTV Cameras' },
  { key: 'trafficIncidents', label: 'LTA', title: 'Live LTA Traffic Incidents' },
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
  const overviewPreset = DATATERMS.find((p) => p.id === 'overview');

  return (
    <aside
      className={`fixed top-14 left-3 sm:left-4 bottom-4 z-20 w-64 sm:w-[276px] flex flex-col gap-2 pointer-events-none transition-all duration-200 ease-out ${
        isOpen ? 'opacity-100 translate-x-0' : 'opacity-0 -translate-x-4'
      }`}
      aria-hidden={!isOpen}
    >
      {/* FILTER: CUSTOM (Compact 2-column grid for zero-scroll fit) */}
      <section
        className={`${
          isOpen ? 'pointer-events-auto' : 'pointer-events-none'
        } cp-panel shrink-0 flex flex-col overflow-hidden`}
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

        <div className="p-1.5 grid grid-cols-2 gap-1">
          {LAYER_CONTROLS.map((ctrl) => {
            const active = layers[ctrl.key];
            return (
              <button
                key={ctrl.key}
                type="button"
                title={ctrl.title}
                onClick={() => onToggleLayer(ctrl.key)}
                className="flex items-center gap-1.5 px-2 py-1 text-left font-mono-tech text-[10px] tracking-wider uppercase transition-colors duration-150 border cursor-pointer"
                style={{
                  backgroundColor: active
                    ? 'rgba(255,255,255,0.055)'
                    : 'transparent',
                  borderColor: active ? 'var(--hud-border)' : 'rgba(255,255,255,0.05)',
                  color: active ? 'var(--hud-text)' : 'var(--hud-muted)',
                  opacity: mapMode === 'mrt' ? 0.58 : 1,
                }}
              >
                <span
                  className="w-1.5 h-1.5 shrink-0 border transition-colors duration-150"
                  style={{
                    backgroundColor: active
                      ? 'var(--hud-accent-2)'
                      : 'transparent',
                    borderColor: active
                      ? 'var(--hud-accent-2)'
                      : 'var(--hud-muted)',
                  }}
                />
                <span className="truncate font-semibold">{ctrl.label}</span>
              </button>
            );
          })}
        </div>

        <div className="px-3 py-1 border-t border-white/10 flex items-center justify-between font-mono-tech text-[9px] tracking-wider uppercase">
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

      {/* DATATERMS: Compact Zero-Scroll Categorized Icon Grid */}
      <section
        className={`${
          isOpen ? 'pointer-events-auto' : 'pointer-events-none'
        } cp-panel shrink min-h-0 flex flex-col overflow-hidden`}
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
          {overviewPreset && (
            <button
              type="button"
              onClick={() => onSelectDataterm(overviewPreset)}
              title={`${overviewPreset.label} (${overviewPreset.code})`}
              className="flex items-center gap-1 px-1.5 py-0.5 border font-mono-tech text-[9px] tracking-wider uppercase transition-colors cursor-pointer"
              style={{
                borderColor:
                  activeDatatermId === overviewPreset.id
                    ? 'var(--hud-accent)'
                    : 'rgba(255,255,255,0.16)',
                backgroundColor:
                  activeDatatermId === overviewPreset.id
                    ? 'rgba(181, 77, 94, 0.20)'
                    : 'transparent',
                color:
                  activeDatatermId === overviewPreset.id
                    ? 'var(--hud-text)'
                    : 'var(--hud-accent-2)',
              }}
            >
              <Globe className="w-2.5 h-2.5" />
              <span>{overviewPreset.shortLabel ?? 'ALL SG'}</span>
            </button>
          )}
        </div>

        <div className="p-2 overflow-y-auto cp-scroll flex flex-col gap-2">
          {DATATERM_GROUPS.map((grp) => {
            const items = DATATERMS.filter(
              (p) => p.category === grp.key && p.id !== 'overview',
            );
            if (items.length === 0) return null;
            return (
              <div key={grp.key} className="flex flex-col gap-1">
                <div
                  className="px-0.5 font-mono-tech text-[9px] tracking-[0.18em] uppercase border-b border-white/10 pb-0.5"
                  style={{
                    color:
                      grp.key === 'PERSONAL'
                        ? 'var(--hud-accent-2)'
                        : 'var(--hud-muted)',
                  }}
                >
                  {grp.label}
                </div>
                <div className={`grid ${grp.colsClass} gap-1`}>
                  {items.map((preset) => {
                    const isActive = activeDatatermId === preset.id;
                    const Icon =
                      (preset.icon ? DATATERM_ICONS[preset.icon] : undefined) ??
                      MapPin;
                    const shortText =
                      preset.shortLabel ?? preset.label.split(' ')[0];
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        title={`${preset.label} (${preset.code})`}
                        onClick={() => onSelectDataterm(preset)}
                        className="flex flex-col items-center justify-center gap-0.5 py-1.5 px-0.5 border transition-colors duration-150 cursor-pointer hover:bg-white/5"
                        style={{
                          backgroundColor: isActive
                            ? grp.key === 'PERSONAL'
                              ? 'rgba(94, 163, 194, 0.16)'
                              : 'rgba(181, 77, 94, 0.18)'
                            : 'rgba(255,255,255,0.02)',
                          borderColor: isActive
                            ? grp.key === 'PERSONAL'
                              ? 'var(--hud-accent-2)'
                              : 'var(--hud-accent)'
                            : 'rgba(255,255,255,0.08)',
                          color: isActive
                            ? 'var(--hud-text)'
                            : grp.key === 'PERSONAL'
                              ? 'var(--hud-accent-2)'
                              : 'var(--hud-muted)',
                        }}
                      >
                        <Icon
                          className="w-3.5 h-3.5 shrink-0"
                          style={{
                            color: isActive
                              ? '#ffffff'
                              : grp.key === 'PERSONAL'
                                ? 'var(--hud-accent-2)'
                                : 'var(--hud-muted)',
                          }}
                        />
                        <span className="font-mono-tech text-[8.5px] leading-none tracking-wider uppercase truncate max-w-full">
                          {shortText}
                        </span>
                      </button>
                    );
                  })}
                </div>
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

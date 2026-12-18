import { useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  Copy,
  Info,
  Minus,
  Plus,
  RefreshCw,
  X,
} from 'lucide-react';
import type { SelectedIntel, ViewportTelemetry } from './MapCanvas';

interface IntelPanelProps {
  telemetry: ViewportTelemetry;
  selectedIntel: SelectedIntel | null;
  onClearIntel: () => void;
  onRefreshNetcam?: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
}

export function IntelPanel({
  telemetry,
  selectedIntel,
  onClearIntel,
  onRefreshNetcam,
  onZoomIn,
  onZoomOut,
}: IntelPanelProps) {
  const [copied, setCopied] = useState(false);
  const [isInfoOpen, setIsInfoOpen] = useState(false);

  const handleCopyCoords = async (lat: number, lng: number) => {
    try {
      await navigator.clipboard.writeText(`${lat.toFixed(5)}, ${lng.toFixed(5)}`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard blocked in non-HTTPS contexts; ignore silently
    }
  };

  const isNetcam = selectedIntel?.sourceType === 'netcam';

  return (
    <div
      className={`pointer-events-none fixed bottom-4 right-3 sm:right-4 z-20 flex flex-col items-end gap-2 ${
        isNetcam ? 'max-w-[496px]' : 'max-w-[300px]'
      }`}
    >
      {selectedIntel && (
        <div
          className={`pointer-events-auto cp-panel cp-chamfer p-3 ${
            isNetcam ? 'w-[410px] sm:w-[468px] max-w-[calc(100vw-24px)]' : 'w-72'
          }`}
        >
          <div className="flex items-start justify-between gap-2 pb-2 border-b border-white/10">
            <div className="min-w-0">
              <div
                className="font-mono-tech text-[10px] tracking-[0.16em] uppercase"
                style={{ color: 'var(--hud-accent-2)' }}
              >
                {selectedIntel.sourceType === 'mrt'
                  ? 'MRT TRANSIT NODE'
                  : selectedIntel.sourceType === 'netcam'
                    ? 'EXPRESSWAY NETCAM'
                    : selectedIntel.sourceType === 'incident'
                      ? 'LTA TRAFFIC ALERT'
                      : selectedIntel.sourceType === 'building'
                        ? 'TARGET STRUCTURE'
                        : selectedIntel.sourceType === 'search'
                          ? 'GRID WAYPOINT'
                          : 'SECTOR SCAN'}
              </div>
              <h3 className="text-sm font-bold tracking-wider text-[var(--hud-text)] uppercase truncate">
                {selectedIntel.title}
              </h3>
              {selectedIntel.subtitle && (
                <p
                  className="text-[11px] font-mono-tech truncate"
                  style={{ color: 'var(--hud-muted)' }}
                >
                  {selectedIntel.subtitle}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onClearIntel}
              className="text-[var(--hud-muted)] hover:text-[var(--hud-text)] cursor-pointer"
              aria-label="Close intel card"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="pt-2 flex flex-col gap-1.5 font-mono-tech text-[11px]">
            {selectedIntel.sourceType === 'netcam' && selectedIntel.cameraImageUrl && (
              <div className="flex flex-col gap-2 pb-1">
                <div className="relative aspect-video w-full overflow-hidden border border-[#5ce1e6]/40 bg-black/70">
                  <img
                    src={selectedIntel.cameraImageUrl}
                    alt={selectedIntel.title}
                    className="w-full h-full object-cover"
                  />
                  <div className="pointer-events-none absolute inset-0 cp-scanlines opacity-50" />
                  {/* Tactical viewfinder corner brackets */}
                  <span className="pointer-events-none absolute top-1 left-1 w-2.5 h-2.5 border-t-2 border-l-2 border-[#5ce1e6]/75" />
                  <span className="pointer-events-none absolute top-1 right-1 w-2.5 h-2.5 border-t-2 border-r-2 border-[#5ce1e6]/75" />
                  <span className="pointer-events-none absolute bottom-1 left-1 w-2.5 h-2.5 border-b-2 border-l-2 border-[#5ce1e6]/75" />
                  <span className="pointer-events-none absolute bottom-1 right-1 w-2.5 h-2.5 border-b-2 border-r-2 border-[#5ce1e6]/75" />
                  <div className="absolute top-2 left-2 flex items-center gap-1.5 px-2 py-0.5 bg-black/75 border border-white/15 text-[10px] tracking-wider text-[#8af0f5]">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#ff4252] animate-pulse" />
                    <Camera className="w-3 h-3" />
                    <span>LIVE · {selectedIntel.cameraTimestamp ?? 'SGT'}</span>
                  </div>
                  {selectedIntel.subtitle && (
                    <div className="absolute top-2 right-2 px-1.5 py-0.5 bg-black/75 border border-white/15 text-[9px] tracking-wider text-white/80">
                      {selectedIntel.subtitle}
                    </div>
                  )}
                </div>
                {onRefreshNetcam && (
                  <button
                    type="button"
                    onClick={onRefreshNetcam}
                    className="flex items-center justify-center gap-1.5 px-2 py-1 border border-white/15 text-[10px] hover:bg-white/5 cursor-pointer"
                    style={{ color: 'var(--hud-accent-2)' }}
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>REFRESH FEED</span>
                  </button>
                )}
              </div>
            )}

            {selectedIntel.sourceType === 'incident' && selectedIntel.incidentMessage && (
              <div
                className="p-2 border text-[10px] leading-relaxed"
                style={{
                  borderColor:
                    selectedIntel.incidentSeverity === 'high'
                      ? 'rgba(232, 74, 88, 0.55)'
                      : 'rgba(245, 163, 26, 0.45)',
                  backgroundColor: 'rgba(20, 12, 18, 0.65)',
                  color: 'var(--hud-text)',
                }}
              >
                <div className="flex items-center gap-1.5 pb-1 text-[9px] font-semibold tracking-wider text-[#f5a31a]">
                  <AlertTriangle className="w-3 h-3" />
                  <span>{selectedIntel.incidentType ?? 'INCIDENT'}</span>
                </div>
                {selectedIntel.incidentMessage}
              </div>
            )}

            {selectedIntel.mrtLines && selectedIntel.mrtLines.length > 0 && (
              <div className="flex flex-wrap items-center gap-1 pb-0.5">
                {selectedIntel.mrtLines.map((ln) => (
                  <span
                    key={ln.code}
                    className="px-1.5 py-0.5 text-[10px] font-semibold tracking-wider border"
                    style={{
                      borderColor: ln.color,
                      color: '#f0f7fc',
                      backgroundColor: 'rgba(6, 11, 22, 0.75)',
                    }}
                  >
                    {ln.code}
                  </span>
                ))}
                {selectedIntel.stationCodes && (
                  <span
                    className="ml-auto text-[10px]"
                    style={{ color: 'var(--hud-text)' }}
                  >
                    {selectedIntel.stationCodes}
                  </span>
                )}
              </div>
            )}

            <div className="flex justify-between gap-2">
              <span style={{ color: 'var(--hud-muted)' }}>SECTOR</span>
              <span className="text-[var(--hud-text)] text-right truncate">
                {selectedIntel.district}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span style={{ color: 'var(--hud-muted)' }}>REGION</span>
              <span
                className="font-semibold"
                style={{ color: selectedIntel.regionColor }}
              >
                {selectedIntel.region}
              </span>
            </div>
            {typeof selectedIntel.heightMeters === 'number' && (
              <div className="flex justify-between gap-2">
                <span style={{ color: 'var(--hud-muted)' }}>ELEVATION</span>
                <span style={{ color: 'var(--hud-accent)' }}>
                  {selectedIntel.heightMeters}M
                  {selectedIntel.baseHeightMeters
                    ? ` (BASE ${selectedIntel.baseHeightMeters}M)`
                    : ''}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between gap-2 pt-0.5">
              <span style={{ color: 'var(--hud-accent-2)' }}>
                {selectedIntel.lat.toFixed(5)}, {selectedIntel.lng.toFixed(5)}
              </span>
              <button
                type="button"
                onClick={() =>
                  handleCopyCoords(selectedIntel.lat, selectedIntel.lng)
                }
                className="flex items-center gap-1 px-1.5 py-0.5 border border-white/15 text-[10px] hover:bg-white/5 cursor-pointer"
                style={{ color: 'var(--hud-accent-2)' }}
              >
                {copied ? (
                  <>
                    <Check className="w-3 h-3 text-[#6fd69b]" />
                    <span>COPIED</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>COPY</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {isInfoOpen && (
        <div className="pointer-events-auto cp-panel cp-chamfer p-3 w-72">
          <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-white/10">
            <div className="flex items-center gap-1.5">
              <Info
                className="w-3.5 h-3.5"
                style={{ color: 'var(--hud-accent-2)' }}
              />
              <span
                className="font-mono-tech text-[10px] tracking-[0.16em] uppercase"
                style={{ color: 'var(--hud-text)' }}
              >
                DATA SOURCES // CREDITS
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIsInfoOpen(false)}
              className="text-[var(--hud-muted)] hover:text-[var(--hud-text)] cursor-pointer"
              aria-label="Close credits panel"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="pt-2 flex flex-col gap-1.5 font-mono-tech text-[10px]">
            <div className="flex justify-between gap-2">
              <span style={{ color: 'var(--hud-muted)' }}>BASE MAP</span>
              <span className="text-right">
                <a
                  href="https://www.openstreetmap.org/copyright"
                  target="_blank"
                  rel="noreferrer"
                  className="hover:underline"
                  style={{ color: 'var(--hud-accent-2)' }}
                >
                  OpenStreetMap
                </a>
                <span style={{ color: 'var(--hud-muted)' }}> · </span>
                <a
                  href="https://openfreemap.org/"
                  target="_blank"
                  rel="noreferrer"
                  className="hover:underline"
                  style={{ color: 'var(--hud-accent-2)' }}
                >
                  OpenFreeMap
                </a>
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span style={{ color: 'var(--hud-muted)' }}>3D MASSING</span>
              <span style={{ color: 'var(--hud-text)' }}>SG Open Buildings / OSM</span>
            </div>
            <div className="flex justify-between gap-2">
              <span style={{ color: 'var(--hud-muted)' }}>WEATHER</span>
              <span className="text-right">
                <a
                  href="https://www.weather.gov.sg/weather-rain-area-50km/"
                  target="_blank"
                  rel="noreferrer"
                  className="hover:underline"
                  style={{ color: 'var(--hud-accent-2)' }}
                >
                  MSS SG
                </a>
                <span style={{ color: 'var(--hud-muted)' }}> · </span>
                <a
                  href="https://data.gov.sg/"
                  target="_blank"
                  rel="noreferrer"
                  className="hover:underline"
                  style={{ color: 'var(--hud-accent-2)' }}
                >
                  data.gov.sg
                </a>
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span style={{ color: 'var(--hud-muted)' }}>TRANSIT &amp; GRID</span>
              <span className="text-right">
                <a
                  href="https://datamall.lta.gov.sg/"
                  target="_blank"
                  rel="noreferrer"
                  className="hover:underline"
                  style={{ color: 'var(--hud-accent-2)' }}
                >
                  LTA DataMall
                </a>
                <span style={{ color: 'var(--hud-muted)' }}> · </span>
                <a
                  href="https://www.onemap.gov.sg/"
                  target="_blank"
                  rel="noreferrer"
                  className="hover:underline"
                  style={{ color: 'var(--hud-accent-2)' }}
                >
                  OneMap
                </a>
              </span>
            </div>
          </div>
        </div>
      )}

      <div className="flex items-end gap-2">
        <div className="pointer-events-auto cp-panel flex flex-col">
          <button
            type="button"
            onClick={onZoomIn}
            className="p-2 hover:bg-white/5 border-b border-white/10 cursor-pointer"
            style={{ color: 'var(--hud-accent-2)' }}
            aria-label="Zoom in"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onZoomOut}
            className="p-2 hover:bg-white/5 cursor-pointer"
            style={{ color: 'var(--hud-accent-2)' }}
            aria-label="Zoom out"
          >
            <Minus className="w-4 h-4" />
          </button>
        </div>

        <div className="pointer-events-auto cp-panel cp-chamfer px-3.5 py-2 text-right min-w-[205px]">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setIsInfoOpen((v) => !v)}
              className="p-0.5 border transition-colors cursor-pointer"
              style={{
                borderColor: isInfoOpen
                  ? 'var(--hud-accent-2)'
                  : 'rgba(255,255,255,0.12)',
                backgroundColor: isInfoOpen
                  ? 'rgba(94, 163, 194, 0.16)'
                  : 'transparent',
                color: isInfoOpen ? 'var(--hud-accent-2)' : 'var(--hud-muted)',
              }}
              aria-label="Map data sources and credits"
              title="Data Sources & Credits"
            >
              <Info className="w-3 h-3" />
            </button>
            <span
              className="font-mono-tech text-[10px] tracking-[0.18em] uppercase"
              style={{ color: 'var(--hud-muted)' }}
            >
              {telemetry.region} REGION
            </span>
          </div>
          <div
            className="font-display text-sm font-bold tracking-wider uppercase truncate"
            style={{ color: 'var(--hud-accent-2)' }}
          >
            {telemetry.district}
          </div>
          <div
            className="font-mono-tech text-[10px] mt-0.5"
            style={{ color: 'var(--hud-muted)' }}
          >
            {telemetry.lat.toFixed(4)}°N {telemetry.lng.toFixed(4)}°E · Z
            {telemetry.zoom.toFixed(1)}
          </div>
        </div>
      </div>
    </div>
  );
}

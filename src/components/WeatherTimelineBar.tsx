import { CloudRain, Pause, Play, Radio, Wind } from 'lucide-react';
import type { WeatherTimeline } from '../services/weatherService';

interface WeatherTimelineBarProps {
  timeline: WeatherTimeline | null;
  playhead: number;
  isPlaying: boolean;
  speed: 1 | 2;
  onTogglePlay: () => void;
  onToggleSpeed: () => void;
  onScrub: (value: number) => void;
  onSnapLive: () => void;
}

const MSS_LEGEND_GRADIENT =
  'linear-gradient(to right, #00e8f5, #008c8c, #0f8f47, #3ee038, #f5ea2f, #f59416, #e01b1b, #d814b8)';

function getMssIntensityColor(intensity: number): string {
  if (intensity >= 0.88) return '#d814b8';
  if (intensity >= 0.76) return '#e01b1b';
  if (intensity >= 0.64) return '#f59416';
  if (intensity >= 0.5) return '#f5ea2f';
  if (intensity >= 0.34) return '#3ee038';
  if (intensity >= 0.22) return '#0f8f47';
  if (intensity >= 0.08) return '#00c8d6';
  return 'rgba(130, 165, 190, 0.30)';
}

export function WeatherTimelineBar({
  timeline,
  playhead,
  isPlaying,
  speed,
  onTogglePlay,
  onToggleSpeed,
  onScrub,
  onSnapLive,
}: WeatherTimelineBarProps) {
  const frames = timeline?.frames ?? [];
  const maxIdx = Math.max(0, frames.length - 1);
  const clamped = Math.max(0, Math.min(maxIdx, playhead));
  const curIdx = Math.min(maxIdx, Math.round(clamped));
  const curFrame = frames[curIdx];
  const isLive = !isPlaying && maxIdx - clamped < 0.05;

  const shortStart = (frames[0]?.labelSgt ?? '-2H').replace(' SGT', '');
  const shortEnd = (frames[maxIdx]?.labelSgt ?? 'NOW').replace(' SGT', '');

  return (
    <section className="cp-panel shrink-0 flex flex-col overflow-hidden">
      {/* Header strip matching FILTER: CUSTOM and DATATERMS // JUMP */}
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-white/10">
        <div className="flex items-center gap-2">
          <CloudRain
            className="w-3.5 h-3.5 shrink-0"
            style={{ color: 'var(--hud-accent-2)' }}
          />
          <span
            className="font-mono-tech text-[11px] tracking-[0.16em] uppercase"
            style={{ color: 'var(--hud-text)' }}
          >
            WEATHER RADAR
          </span>
        </div>

        <button
          type="button"
          onClick={onSnapLive}
          className="flex items-center gap-1 px-1.5 py-0.5 border font-mono-tech text-[9px] tracking-wider uppercase cursor-pointer transition-colors"
          style={{
            borderColor: isLive
              ? 'var(--hud-accent-2)'
              : 'rgba(255,255,255,0.16)',
            color: isLive ? 'var(--hud-accent-2)' : 'var(--hud-muted)',
            backgroundColor: isLive
              ? 'rgba(94, 163, 194, 0.14)'
              : 'transparent',
          }}
          title="Snap to live radar frame"
        >
          <Radio className="w-2.5 h-2.5" />
          LIVE
        </button>
      </div>

      {/* Telemetry Row */}
      <div className="px-2.5 pt-1.5 flex items-center justify-between gap-1 font-mono-tech text-[9px] sm:text-[10px] tracking-wider uppercase">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="font-semibold truncate" style={{ color: 'var(--hud-text)' }}>
            {curFrame ? curFrame.labelSgt : 'SYNCING...'}
          </span>
          {timeline && (
            <span
              className="hidden sm:inline px-1 py-0.2 border border-white/15 text-[8px] shrink-0"
              style={{ color: 'var(--hud-accent-2)' }}
            >
              {timeline.sourceLabel}
            </span>
          )}
        </div>

        {timeline && (
          <div
            className="flex items-center gap-1.5 shrink-0"
            style={{ color: 'var(--hud-muted)' }}
          >
            <span>{timeline.airTempC.toFixed(1)}°C</span>
            <span className="flex items-center gap-0.5">
              <Wind className="w-2.5 h-2.5" />
              {timeline.windSpeedKnots.toFixed(0)}KT
            </span>
            <span
              style={{
                color:
                  (curFrame?.peakRainMm ?? 0) > 0
                    ? '#56b9e6'
                    : 'var(--hud-muted)',
              }}
            >
              {curFrame ? `${curFrame.peakRainMm.toFixed(1)}MM` : '0.0MM'}
            </span>
          </div>
        )}
      </div>

      {/* Scrubber Row */}
      <div className="px-2.5 py-1 flex items-center gap-1.5">
        <button
          type="button"
          onClick={onTogglePlay}
          disabled={frames.length < 2}
          className="p-1 border border-white/15 hover:bg-white/10 disabled:opacity-40 cursor-pointer transition-colors shrink-0"
          style={{
            color: isPlaying ? 'var(--hud-accent)' : 'var(--hud-accent-2)',
          }}
          aria-label={isPlaying ? 'Pause weather playback' : 'Play weather playback'}
        >
          {isPlaying ? (
            <Pause className="w-3 h-3" />
          ) : (
            <Play className="w-3 h-3" />
          )}
        </button>

        <button
          type="button"
          onClick={onToggleSpeed}
          className="px-1.5 py-0.5 border border-white/15 font-mono-tech text-[10px] hover:bg-white/10 cursor-pointer shrink-0"
          style={{ color: 'var(--hud-accent-2)' }}
          title="Playback speed"
        >
          {speed}X
        </button>

        <div className="relative flex-1 flex flex-col justify-center h-5 min-w-0">
          <div className="absolute inset-x-0 bottom-0.5 h-3 flex items-end gap-px pointer-events-none px-0.5">
            {frames.map((fr, idx) => {
              const barH = Math.max(2, Math.round(fr.maxIntensity * 12));
              const activeBar = idx === curIdx;
              const barCol = getMssIntensityColor(fr.maxIntensity);
              return (
                <div
                  key={fr.timeSec}
                  className="flex-1 transition-all"
                  style={{
                    height: `${barH}px`,
                    backgroundColor: barCol,
                    opacity: activeBar ? 1 : 0.65,
                  }}
                />
              );
            })}
          </div>

          <input
            type="range"
            min={0}
            max={maxIdx}
            step={0.05}
            value={clamped}
            disabled={frames.length < 2}
            onChange={(e) => onScrub(Number(e.target.value))}
            aria-label="Weather history timeline scrubber"
            className="cp-range relative z-10 w-full h-5 bg-transparent appearance-none cursor-pointer"
          />
        </div>
      </div>

      {/* Footer Row: Time Window & Intensity Legend */}
      <div className="px-2.5 pb-2 flex items-center justify-between gap-1 font-mono-tech text-[9px] tracking-wider uppercase">
        <span style={{ color: 'var(--hud-muted)' }}>
          {shortStart} → {shortEnd}
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          <span style={{ color: 'var(--hud-muted)' }}>LIGHT</span>
          <span
            className="w-14 h-1.5 rounded-sm border border-white/15"
            style={{ background: MSS_LEGEND_GRADIENT }}
          />
          <span style={{ color: 'var(--hud-muted)' }}>HEAVY</span>
        </div>
      </div>
    </section>
  );
}

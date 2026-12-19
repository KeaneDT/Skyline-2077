import { useEffect, useRef, useState } from 'react';
import {
  Building2,
  Compass,
  Loader2,
  MapPin,
  Menu,
  Search,
  TrainFront,
  X,
} from 'lucide-react';
import type { CameraMode, MapMode } from '../map/constants';
import type { PerfTier } from '../map/perfProfile';
import { searchSingaporeLocations, type SgLocationResult } from '../services/geocoder';

interface TopBarProps {
  cameraMode: CameraMode;
  onToggleCamera: () => void;
  mapMode: MapMode;
  onSetMapMode: (mode: MapMode) => void;
  perfTier: PerfTier;
  perfReason: string;
  onTogglePerfTier: () => void;
  onSelectSearchResult: (result: SgLocationResult) => void;
  isDrawerOpen: boolean;
  onToggleDrawer: () => void;
  isBuildingsLoading: boolean;
  fps: number;
  hideKeyboardHints?: boolean;
  hideSearch?: boolean;
  hideTelemetry?: boolean;
}

export function TopBar({
  cameraMode,
  onToggleCamera,
  mapMode,
  onSetMapMode,
  perfTier,
  perfReason,
  onTogglePerfTier,
  onSelectSearchResult,
  isDrawerOpen,
  onToggleDrawer,
  isBuildingsLoading,
  fps,
  hideKeyboardHints = false,
  hideSearch = false,
  hideTelemetry = false,
}: TopBarProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SgLocationResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [sgtTime, setSgtTime] = useState(() => formatSgtTime());
  const searchWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (hideTelemetry) return;
    const id = window.setInterval(() => {
      setSgtTime(formatSgtTime());
    }, 1000);
    return () => window.clearInterval(id);
  }, [hideTelemetry]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (!searchWrapRef.current?.contains(e.target as Node)) {
        setIsDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setSearchError(null);
      setIsSearching(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setIsSearching(true);
      setSearchError(null);
      try {
        const items = await searchSingaporeLocations(trimmed, controller.signal);
        setResults(items);
        setIsDropdownOpen(true);
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setSearchError('GRID SEARCH UPLINK TIMEOUT');
        }
      } finally {
        setIsSearching(false);
      }
    }, 280);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  return (
    <header className="pointer-events-none fixed top-0 left-0 right-0 z-30 flex items-center justify-between gap-2.5 px-3 py-2.5 sm:px-4">
      {/* Left: Unified SKYLINE menu button + Search directly beside it */}
      <div className="pointer-events-auto flex items-center gap-2 min-w-0 flex-1 max-w-[560px]">
        <button
          type="button"
          onClick={onToggleDrawer}
          aria-label="Toggle SKYLINE Menu"
          aria-expanded={isDrawerOpen}
          className="cp-panel cp-chamfer h-8 px-3 flex items-center gap-2 shrink-0 transition-colors duration-200 cursor-pointer hover:bg-white/5"
          style={{
            borderColor: isDrawerOpen ? 'var(--hud-accent-2)' : 'var(--hud-border)',
          }}
          title="Toggle SKYLINE Menu (Layers, Dataterms & Weather)"
        >
          <Menu
            className="w-3.5 h-3.5"
            style={{
              color: isDrawerOpen ? 'var(--hud-accent-2)' : 'var(--hud-muted)',
            }}
          />
          <span
            className="inline-block w-1.5 h-1.5 rounded-full"
            style={{ backgroundColor: 'var(--hud-accent)' }}
          />
          <span
            className="font-display text-xs font-bold tracking-[0.18em]"
            style={{ color: 'var(--hud-text)' }}
          >
            SKYLINE
          </span>
          <span
            className="hidden md:inline font-mono-tech text-[11px] tracking-wider"
            style={{ color: 'var(--hud-muted)' }}
          >
            // SG
          </span>
        </button>

        {!hideSearch && (
          <div ref={searchWrapRef} className="relative flex-1 min-w-0 max-w-xs sm:max-w-sm">
            <div className="cp-panel h-8 flex items-center px-2.5 gap-2 transition-colors duration-200 focus-within:border-[var(--hud-accent-2)]">
              <Search
                className="w-3.5 h-3.5 shrink-0"
                style={{ color: 'var(--hud-accent-2)' }}
              />
              <input
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setIsDropdownOpen(true);
                }}
                onFocus={() => {
                  if (results.length > 0) setIsDropdownOpen(true);
                }}
                placeholder="SEARCH SG ADDRESS, POSTAL, MRT..."
                className="w-full bg-transparent text-xs font-mono-tech tracking-wide text-[var(--hud-text)] placeholder:text-[var(--hud-muted)]/75 focus:outline-none"
              />
              {isSearching && (
                <Loader2
                  className="w-3.5 h-3.5 animate-spin shrink-0"
                  style={{ color: 'var(--hud-accent-2)' }}
                />
              )}
              {query && !isSearching && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setResults([]);
                    setIsDropdownOpen(false);
                  }}
                  className="text-[var(--hud-muted)] hover:text-[var(--hud-text)] transition-colors cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {isDropdownOpen &&
              (results.length > 0 ||
                searchError ||
                (query.trim().length >= 2 && !isSearching)) && (
                <div className="cp-panel absolute left-0 right-0 mt-1.5 max-h-64 overflow-y-auto cp-scroll">
                  {searchError && (
                    <div
                      className="px-3 py-2 text-xs font-mono-tech"
                      style={{ color: 'var(--hud-accent)' }}
                    >
                      {searchError}
                    </div>
                  )}
                  {!searchError && results.length === 0 && (
                    <div
                      className="px-3 py-2 text-xs font-mono-tech"
                      style={{ color: 'var(--hud-muted)' }}
                    >
                      NO MATCHING GRID COORDINATES
                    </div>
                  )}
                  {results.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        onSelectSearchResult(item);
                        setQuery(item.name);
                        setIsDropdownOpen(false);
                      }}
                      className="w-full text-left px-3 py-2 border-b border-white/5 last:border-b-0 hover:bg-white/5 transition-colors flex items-start gap-2 cursor-pointer"
                    >
                      <MapPin
                        className="w-3.5 h-3.5 mt-0.5 shrink-0"
                        style={{ color: 'var(--hud-accent)' }}
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold tracking-wider text-[var(--hud-text)] truncate">
                          {item.name}
                        </div>
                        <div
                          className="text-[11px] font-mono-tech truncate"
                          style={{ color: 'var(--hud-muted)' }}
                        >
                          {item.address}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
          </div>
        )}

        {isBuildingsLoading && (
          <div className="cp-panel h-8 px-2.5 flex items-center gap-1.5 shrink-0 font-mono-tech text-[10px] tracking-wider text-[var(--hud-accent-2)]">
            <Loader2 className="w-3 h-3 animate-spin" />
            <span className="hidden xl:inline">LOADING 137K</span>
          </div>
        )}
      </div>

      {/* Right: Map Mode Switch (City / MRT Logo) + Camera Toggle + Telemetry */}
      <div className="pointer-events-auto flex items-center gap-2 shrink-0">
        <div
          className="cp-panel h-8 flex items-center p-0.5 gap-0.5"
          title={
            hideKeyboardHints
              ? 'Switch Dedicated City Grid vs MRT Holo-Rail Map'
              : 'Switch Dedicated City Grid vs MRT Holo-Rail Map (Shortcut: R)'
          }
        >
          <button
            type="button"
            onClick={() => onSetMapMode('city')}
            aria-label="City 3D Grid Mode"
            title={hideKeyboardHints ? 'City 3D Grid' : 'City 3D Grid (R)'}
            className="h-full px-2.5 flex items-center justify-center border transition-colors duration-150 cursor-pointer"
            style={{
              backgroundColor:
                mapMode === 'city' ? 'rgba(181, 77, 94, 0.20)' : 'transparent',
              borderColor:
                mapMode === 'city' ? 'var(--hud-accent)' : 'transparent',
              color:
                mapMode === 'city' ? 'var(--hud-text)' : 'var(--hud-muted)',
            }}
          >
            <Building2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onSetMapMode('mrt')}
            aria-label="MRT Holo-Rail Mode"
            title={hideKeyboardHints ? 'MRT Holo-Rail Map' : 'MRT Holo-Rail Map (R)'}
            className="h-full px-2.5 flex items-center justify-center border transition-colors duration-150 cursor-pointer"
            style={{
              backgroundColor:
                mapMode === 'mrt' ? 'rgba(94, 163, 194, 0.22)' : 'transparent',
              borderColor:
                mapMode === 'mrt' ? 'var(--hud-accent-2)' : 'transparent',
              color:
                mapMode === 'mrt' ? 'var(--hud-accent-2)' : 'var(--hud-muted)',
            }}
          >
            <TrainFront className="w-3.5 h-3.5" />
          </button>
          {!hideKeyboardHints && (
            <span
              className="hidden xl:inline font-mono-tech text-[10px] px-1 mx-0.5 border"
              style={{
                borderColor: 'var(--hud-border)',
                color: 'var(--hud-muted)',
              }}
            >
              R
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={onToggleCamera}
          className="cp-panel h-8 flex items-center gap-1.5 px-2.5 text-xs font-semibold tracking-widest uppercase hover:bg-white/5 transition-colors duration-200 cursor-pointer"
          style={{ color: 'var(--hud-accent-2)' }}
          title={
            hideKeyboardHints
              ? 'Toggle Fixed 3D Isometric / Top-Down 2D View'
              : 'Toggle Fixed 3D Isometric / Top-Down 2D View (Shortcut: M)'
          }
        >
          <Compass className="w-3.5 h-3.5" style={{ color: 'var(--hud-accent)' }} />
          <span className="hidden sm:inline">
            {cameraMode === 'isometric' ? '3D ANGLED' : 'TOP-DOWN'}
          </span>
          {!hideKeyboardHints && (
            <span
              className="hidden md:inline font-mono-tech text-[10px] px-1 border"
              style={{
                borderColor: 'var(--hud-border)',
                color: 'var(--hud-muted)',
              }}
            >
              M
            </span>
          )}
        </button>

        {hideTelemetry ? (
          <button
            type="button"
            onClick={onTogglePerfTier}
            className="cp-panel h-8 px-2.5 flex items-center font-mono-tech text-[10px] tracking-wider uppercase transition-colors cursor-pointer"
            style={{
              borderColor:
                perfTier === 'eco'
                  ? 'rgba(245, 163, 26, 0.55)'
                  : 'var(--hud-border)',
              backgroundColor:
                perfTier === 'eco' ? 'rgba(245, 163, 26, 0.14)' : undefined,
              color: perfTier === 'eco' ? '#f5b84c' : 'var(--hud-muted)',
            }}
            title={`Renderer: ${perfTier.toUpperCase()} (${perfReason}). Click to switch HD / ECO mode.`}
          >
            {perfTier === 'eco' ? 'ECO' : 'HD'}
          </button>
        ) : (
          <div className="hidden lg:flex cp-panel h-8 px-2.5 items-center gap-2 font-mono-tech text-xs">
            <span style={{ color: 'var(--hud-muted)' }}>{sgtTime} SGT</span>
            <span style={{ color: 'var(--hud-accent-2)' }}>{fps} FPS</span>
            <button
              type="button"
              onClick={onTogglePerfTier}
              className="px-1.5 py-0.5 text-[10px] tracking-wider uppercase border transition-colors cursor-pointer"
              style={{
                borderColor:
                  perfTier === 'eco'
                    ? 'rgba(245, 163, 26, 0.55)'
                    : 'var(--hud-border)',
                backgroundColor:
                  perfTier === 'eco' ? 'rgba(245, 163, 26, 0.14)' : 'transparent',
                color: perfTier === 'eco' ? '#f5b84c' : 'var(--hud-muted)',
              }}
              title={`Renderer: ${perfTier.toUpperCase()} (${perfReason}). Click to switch HD / ECO mode.`}
            >
              {perfTier === 'eco' ? 'ECO' : 'HD'}
            </button>
          </div>
        )}
      </div>
    </header>
  );
}

function formatSgtTime(): string {
  return new Intl.DateTimeFormat('en-SG', {
    timeZone: 'Asia/Singapore',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date());
}

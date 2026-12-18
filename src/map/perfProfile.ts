export type PerfTier = 'high' | 'eco';

export interface GpuDetectionResult {
  tier: PerfTier;
  isSoftwareRenderer: boolean;
  renderer: string;
  reason: string;
}

export interface PerfConfig {
  maxPixelRatio: number;
  antialias: boolean;
  animIntervalMs: number;
  cloudFboScale: number;
  cloudMaxW: number;
  cloudMaxH: number;
  cloudIntervalMs: number;
  bioHexExtruded: boolean;
  showBridgeDetails: boolean;
  showChangiShadows: boolean;
  allowCyberRain: boolean;
  ecoMinBuildingHeight: number;
}

const SOFTWARE_RENDERER_RE =
  /swiftshader|llvmpipe|softpipe|software|microsoft basic render|warp|lavapipe|mesa offscreen|subzero/i;

export function detectInitialPerfProfile(): GpuDetectionResult {
  if (typeof document === 'undefined') {
    return {
      tier: 'high',
      isSoftwareRenderer: false,
      renderer: 'SSR',
      reason: 'Server context',
    };
  }

  let canvas: HTMLCanvasElement | null = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;

  try {
    // WebGL spec: failIfMajorPerformanceCaveat=true rejects SwiftShader / WARP CPU rasterizers
    const hwGl =
      canvas.getContext('webgl2', {
        powerPreference: 'high-performance',
        failIfMajorPerformanceCaveat: true,
      }) ??
      canvas.getContext('webgl', {
        powerPreference: 'high-performance',
        failIfMajorPerformanceCaveat: true,
      });

    if (!hwGl) {
      const swGl =
        canvas.getContext('webgl2', { powerPreference: 'high-performance' }) ??
        canvas.getContext('webgl', { powerPreference: 'high-performance' });
      const renderer = readRendererString(swGl) || 'Software / No Hardware WebGL';
      swGl?.getExtension('WEBGL_lose_context')?.loseContext();
      return {
        tier: 'eco',
        isSoftwareRenderer: true,
        renderer,
        reason: 'Hardware acceleration disabled or software rasterizer detected',
      };
    }

    const renderer = readRendererString(hwGl) || 'Hardware WebGL';
    const isSoftware = SOFTWARE_RENDERER_RE.test(renderer);
    hwGl.getExtension('WEBGL_lose_context')?.loseContext();

    return {
      tier: isSoftware ? 'eco' : 'high',
      isSoftwareRenderer: isSoftware,
      renderer,
      reason: isSoftware
        ? 'Software WebGL renderer detected'
        : 'Hardware GPU WebGL active',
    };
  } catch {
    return {
      tier: 'eco',
      isSoftwareRenderer: true,
      renderer: 'Unknown',
      reason: 'WebGL probe failed',
    };
  } finally {
    canvas = null;
  }
}

function readRendererString(
  gl: WebGLRenderingContext | WebGL2RenderingContext | null,
): string {
  if (!gl) return '';
  try {
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (dbg) {
      const unmasked = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL);
      if (typeof unmasked === 'string' && unmasked.trim()) return unmasked.trim();
    }
    const fallback = gl.getParameter(gl.RENDERER);
    return typeof fallback === 'string' ? fallback.trim() : '';
  } catch {
    return '';
  }
}

export function getPerfConfig(tier: PerfTier): PerfConfig {
  if (tier === 'eco') {
    return {
      maxPixelRatio: 1.0,
      antialias: false,
      animIntervalMs: 140,
      cloudFboScale: 0.24,
      cloudMaxW: 300,
      cloudMaxH: 180,
      cloudIntervalMs: 420,
      bioHexExtruded: false,
      showBridgeDetails: false,
      showChangiShadows: false,
      allowCyberRain: false,
      ecoMinBuildingHeight: 18,
    };
  }

  return {
    maxPixelRatio: 1.5,
    antialias: true,
    animIntervalMs: 33,
    cloudFboScale: 0.4,
    cloudMaxW: 560,
    cloudMaxH: 340,
    cloudIntervalMs: 180,
    bioHexExtruded: true,
    showBridgeDetails: true,
    showChangiShadows: true,
    allowCyberRain: true,
    ecoMinBuildingHeight: 0,
  };
}

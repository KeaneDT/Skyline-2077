import { writeOxbloodRgba } from './themes';

const MAGIC_SG3D = 0x53473344;

export interface BinaryBuildingsDataset {
  polygonCount: number;
  startIndices: Uint32Array;
  positions: Float32Array;
  elevations: Float32Array;
  colors: Uint8Array;
  heights: Uint16Array;
  bases: Uint16Array;
}

export async function loadSgBuildingsBinary(
  signal?: AbortSignal,
): Promise<BinaryBuildingsDataset> {
  const url = './data/sg-buildings.bin';
  const res = await fetch(url, { signal });
  if (!res.ok) {
    throw new Error(`Failed to fetch sg-buildings.bin (${res.status})`);
  }

  const buffer = await res.arrayBuffer();
  const header = new Uint32Array(buffer, 0, 4);
  if (header[0] !== MAGIC_SG3D || header[1] !== 1) {
    throw new Error('Invalid sg-buildings.bin header');
  }

  const polygonCount = header[2];
  const totalVertexCount = header[3];

  const headerBytes = 16;
  const startIndicesBytes = (polygonCount + 1) * 4;
  const heightsBytes = polygonCount * 2;
  const basesBytes = polygonCount * 2;
  const coordsOffsetRaw =
    headerBytes + startIndicesBytes + heightsBytes + basesBytes;
  const coordsOffset = (coordsOffsetRaw + 3) & ~3;

  const startIndices = new Uint32Array(buffer, headerBytes, polygonCount + 1);
  const heights = new Uint16Array(
    buffer,
    headerBytes + startIndicesBytes,
    polygonCount,
  );
  const bases = new Uint16Array(
    buffer,
    headerBytes + startIndicesBytes + heightsBytes,
    polygonCount,
  );
  const coords = new Float32Array(buffer, coordsOffset, totalVertexCount * 2);

  // Build GPU-ready vertex attributes in one linear pass (~15ms)
  const positions = new Float32Array(totalVertexCount * 3);
  const elevations = new Float32Array(totalVertexCount);
  const colors = new Uint8Array(totalVertexCount * 4);

  const rgbaTmp = new Uint8Array(4);

  for (let p = 0; p < polygonCount; p++) {
    const vStart = startIndices[p];
    const vEnd = startIndices[p + 1];
    const h = heights[p];
    const b = bases[p];
    const relHeight = Math.max(1, h - b);
    writeOxbloodRgba(h, rgbaTmp, 0);

    const r = rgbaTmp[0];
    const g = rgbaTmp[1];
    const bl = rgbaTmp[2];
    const a = rgbaTmp[3];

    for (let v = vStart; v < vEnd; v++) {
      const p3 = v * 3;
      const c2 = v * 2;
      const col4 = v * 4;

      positions[p3] = coords[c2];
      positions[p3 + 1] = coords[c2 + 1];
      positions[p3 + 2] = b;

      elevations[v] = relHeight;

      colors[col4] = r;
      colors[col4 + 1] = g;
      colors[col4 + 2] = bl;
      colors[col4 + 3] = a;
    }
  }

  return {
    polygonCount,
    startIndices,
    positions,
    elevations,
    colors,
    heights,
    bases,
  };
}

/**
 * CI PWA 아이콘 PNG 생성 (빌드 전 실행).
 * 검은 둥근 사각형 + 흰 심볼(모자+B+나비넥타이). 외부 의존성 없이
 * 폴리곤 스캔라인 채우기와 zlib PNG 인코딩으로 만든다.
 */
import { deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

function cubic(p0, p1, p2, p3, n = 48) {
  const pts = []
  for (let i = 0; i <= n; i++) {
    const t = i / n
    const u = 1 - t
    pts.push([
      u ** 3 * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t ** 3 * p3[0],
      u ** 3 * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t ** 3 * p3[1],
    ])
  }
  return pts
}

function roundedRect(x0, y0, x1, y1, r) {
  const pts = []
  const corners = [
    [x1 - r, y0 + r, -90],
    [x1 - r, y1 - r, 0],
    [x0 + r, y1 - r, 90],
    [x0 + r, y0 + r, 180],
  ]
  for (const [cx, cy, start] of corners) {
    for (let i = 0; i <= 12; i++) {
      const a = ((start + (i / 12) * 90) * Math.PI) / 180
      pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)])
    }
  }
  return pts
}

function counter(x, y, w, h) {
  return [
    [x, y],
    [x + w - h / 2, y],
    ...cubic([x + w - h / 2, y], [x + w, y], [x + w, y + h / 2], [x + w, y + h / 2]),
    ...cubic([x + w, y + h / 2], [x + w, y + h], [x + w - h / 2, y + h], [x + w - h / 2, y + h]),
    [x, y + h],
  ]
}

/** 심볼 폴리곤들 (64x104 좌표계). 카운터는 even-odd로 뚫린다. */
function symbolPolygons() {
  const b = [
    [15, 33],
    [40, 33],
    ...cubic([40, 33], [50.5, 33], [57, 38.2], [57, 46.2]),
    ...cubic([57, 46.2], [57, 51.8], [54, 56], [49, 58.1]),
    ...cubic([49, 58.1], [55.8, 60.1], [59.5, 64.5], [59.5, 70.8]),
    ...cubic([59.5, 70.8], [59.5, 80.4], [52, 86], [41, 86]),
    [15, 86],
  ]
  return [
    roundedRect(16, 3, 48, 20, 3),
    roundedRect(3, 19, 61, 28, 4),
    b,
    counter(28.5, 42.5, 16, 9.6),
    counter(28.5, 61.5, 18, 11),
    [
      [13, 89.5],
      [29.5, 96],
      [13, 102.5],
    ],
    [
      [51, 89.5],
      [34.5, 96],
      [51, 102.5],
    ],
    [
      [29.8, 93.2],
      [34.2, 93.2],
      [34.2, 98.8],
      [29.8, 98.8],
    ],
  ]
}

/** 스캔라인 교차점 목록 (even-odd 채우기용). */
function scanlineCrossings(polys, py) {
  const xs = []
  for (const poly of polys) {
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i]
      const [xj, yj] = poly[j]
      if (yi > py !== yj > py) xs.push(((xj - xi) * (py - yi)) / (yj - yi) + xi)
    }
  }
  return xs.sort((a, b) => a - b)
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

function crc32(buf) {
  let c = 0xffffffff
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}

function encodePng(size, rgba, height = size) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // RGBA
  const raw = Buffer.alloc(height * (size * 4 + 1))
  for (let y = 0; y < height; y++) {
    raw[y * (size * 4 + 1)] = 0
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4)
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

function renderIcon(size) {
  const SS = 4
  const W = size * SS
  const rgba = Buffer.alloc(size * size * 4)
  const polys = symbolPolygons()
  const scale = (W * 3.125) / 512
  const ox = (W * 156) / 512
  const oy = (W * 76) / 512
  const radius = (W * 112) / 512
  for (let y = 0; y < size; y++) {
    // 서브행마다 심볼 교차 구간을 미리 구한다
    const rows = []
    for (let sy = 0; sy < SS; sy++) {
      const py = y * SS + sy + 0.5
      rows.push(scanlineCrossings(polys, (py - oy) / scale))
    }
    for (let x = 0; x < size; x++) {
      let black = 0
      let white = 0
      for (let sy = 0; sy < SS; sy++) {
        const py = y * SS + sy + 0.5
        const crossings = rows[sy]
        for (let sx = 0; sx < SS; sx++) {
          const px = x * SS + sx + 0.5
          const cx = Math.max(radius, Math.min(W - radius, px))
          const cy = Math.max(radius, Math.min(W - radius, py))
          if ((px - cx) ** 2 + (py - cy) ** 2 > radius ** 2) continue
          black++
          const lx = (px - ox) / scale
          let inside = false
          for (const c of crossings) {
            if (lx < c) inside = !inside
          }
          if (inside) white++
        }
      }
      const total = SS * SS
      const i = (y * size + x) * 4
      rgba[i] = rgba[i + 1] = rgba[i + 2] = Math.round((white / total) * 255)
      rgba[i + 3] = Math.round((black / total) * 255)
    }
  }
  return encodePng(size, rgba)
}

/** OG 이미지(1200x630): 검은 배경 + 가운데 흰 심볼. SVG OG는 일부 플랫폼이 못 읽어 PNG로 만든다. */
function renderOgImage() {
  const W = 1200
  const H = 630
  const rgba = Buffer.alloc(W * H * 4)
  const polys = symbolPolygons()
  const scale = 4.4
  const ox = W / 2 - 32 * scale
  const oy = H / 2 - 52 * scale
  for (let y = 0; y < H; y++) {
    const crossings = scanlineCrossings(polys, (y + 0.5 - oy) / scale)
    for (let x = 0; x < W; x++) {
      const lx = (x + 0.5 - ox) / scale
      let inside = false
      for (const c of crossings) {
        if (lx < c) inside = !inside
      }
      const i = (y * W + x) * 4
      const v = inside ? 255 : 0
      rgba[i] = rgba[i + 1] = rgba[i + 2] = v
      rgba[i + 3] = 255
    }
  }
  return encodePng(W, rgba, H)
}

mkdirSync(join(root, 'public'), { recursive: true })
writeFileSync(join(root, 'public', 'og-image.png'), renderOgImage())
for (const size of [192, 512]) {
  writeFileSync(join(root, 'public', `icon-${size}.png`), renderIcon(size))
}
console.log('CI icons generated: icon-192.png, icon-512.png, og-image.png')

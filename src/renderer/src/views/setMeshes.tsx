import { useFrame } from '@react-three/fiber'
import { beatVisualPulse } from '../lib/beatAudio'
import { artworkAspect, imageFitSize } from '../engine/artworkMapping'
// Set and stage pieces: shapes (riser, round riser, ramp, stairs, arch, flat, drape), surface
// materials with procedural textures, and imported pictures for scenic art and cut-outs.
// Geometry is built in the scene's Z-up frame, centred on the object position, front facing −Y.
import { ScreenFace } from './media'
import { ProjectionMesh } from './ProjectionMesh'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import type { BoxObj, SetMaterial } from '../lib/types'
import { partGeometry, mergedParts, finishMaterial } from './partGeometry'
import { deckGeometry } from './deckGeometry'
import { hollowDeck } from '../engine/deckSystem'

// ---------- procedural textures (generated once, offline) ----------
const texCache = new Map<string, THREE.Texture>()
function canvasTex(key: string, draw: (g: CanvasRenderingContext2D, n: number) => void, n = 512): THREE.Texture {
  const hit = texCache.get(key)
  if (hit) return hit
  const c = document.createElement('canvas')
  c.width = c.height = n
  const g = c.getContext('2d')!
  draw(g, n)
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  texCache.set(key, t)
  return t
}
const rnd = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
const noise = (g: CanvasRenderingContext2D, n: number, base: string, amt: number, seed = 7, size = 1) => {
  g.fillStyle = base
  g.fillRect(0, 0, n, n)
  const r = rnd(seed)
  for (let i = 0; i < n * n * 0.25 / (size * size); i++) {
    const v = Math.floor(r() * amt)
    g.fillStyle = r() > 0.5 ? `rgba(255,255,255,${v / 255})` : `rgba(0,0,0,${v / 255})`
    g.fillRect(r() * n, r() * n, size, size)
  }
}
export const TEX = {
  wood: () => canvasTex('wood', (g, n) => {
    g.fillStyle = '#8a5a34'; g.fillRect(0, 0, n, n)
    const r = rnd(3)
    for (let y = 0; y < n; y += 2) {
      const w = Math.sin(y * 0.05 + Math.sin(y * 0.013) * 3) * 0.5 + 0.5
      g.fillStyle = `rgba(${60 + w * 40},${35 + w * 25},${15 + w * 10},${0.35 + r() * 0.2})`
      g.fillRect(0, y, n, 2)
    }
    for (let x = 0; x < n; x += n / 4) { g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(x, 0, 2, n) } // board joins
  }),
  plywood: () => canvasTex('ply', (g, n) => {
    g.fillStyle = '#c9a774'; g.fillRect(0, 0, n, n)
    for (let y = 0; y < n; y += 3) { g.fillStyle = `rgba(120,80,40,${0.08 + 0.08 * Math.sin(y * 0.09 + Math.sin(y * 0.02) * 4)})`; g.fillRect(0, y, n, 3) }
  }),
  concrete: () => canvasTex('concrete', (g, n) => { noise(g, n, '#6f7072', 26, 11, 2); noise2(g, n) }),
  carpet: () => canvasTex('carpet', (g, n) => noise(g, n, '#2a2c33', 40, 5, 1)),
  marley: () => canvasTex('marley', (g, n) => noise(g, n, '#808080', 10, 9, 2)),
  velour: () => canvasTex('velour', (g, n) => {
    const grd = g.createLinearGradient(0, 0, n, 0)
    for (let i = 0; i <= 8; i++) { grd.addColorStop(i / 8, i % 2 ? '#ffffff' : '#9a9a9a') }
    g.fillStyle = grd; g.fillRect(0, 0, n, n)
  }),
  metal: () => canvasTex('metal', (g, n) => { g.fillStyle = '#9ea3a8'; g.fillRect(0, 0, n, n); const r = rnd(2); for (let y = 0; y < n; y++) { g.fillStyle = `rgba(255,255,255,${r() * 0.06})`; g.fillRect(0, y, n, 1) } })
}
function noise2(g: CanvasRenderingContext2D, n: number) {
  const r = rnd(17)
  for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(0,0,0,${0.03 + r() * 0.05})`; g.beginPath(); g.arc(r() * n, r() * n, 10 + r() * 60, 0, Math.PI * 2); g.fill() }
}

export const MATERIALS: { id: SetMaterial; label: string }[] = [
  { id: 'paint', label: 'Painted (colour)' },
  { id: 'stage-black', label: 'Stage black (matt)' },
  { id: 'marley-black', label: 'Black dance floor' },
  { id: 'marley-white', label: 'White dance floor' },
  { id: 'wood', label: 'Timber boards' },
  { id: 'plywood', label: 'Plywood' },
  { id: 'metal', label: 'Brushed metal' },
  { id: 'mirror', label: 'Mirror / chrome' },
  { id: 'glass', label: 'Glass / perspex' },
  { id: 'gauze', label: 'Gauze / scrim' },
  { id: 'velour', label: 'Velour drape' },
  { id: 'concrete', label: 'Concrete' },
  { id: 'carpet', label: 'Carpet' }
]

/** A physically based material for a set surface. `realistic` adds textures; otherwise flat colours keep the plan view clean. */
export function setMaterial(m: SetMaterial | undefined, color: string, realistic: boolean, opacity = 1): THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial {
  const rep = (t: THREE.Texture, r = 1) => { const c = t.clone(); c.repeat.set(r, r); c.needsUpdate = true; return c }
  const transparent = opacity < 1
  const base = { transparent, opacity, side: THREE.FrontSide }
  switch (m) {
    case 'stage-black': return new THREE.MeshStandardMaterial({ ...base, color: '#141518', roughness: 0.95, metalness: 0 })
    case 'marley-black': return new THREE.MeshStandardMaterial({ ...base, color: '#1a1b1e', roughness: 0.55, metalness: 0, map: realistic ? rep(TEX.marley(), 2) : null })
    case 'marley-white': return new THREE.MeshStandardMaterial({ ...base, color: '#e8e8e8', roughness: 0.5, metalness: 0, map: realistic ? rep(TEX.marley(), 2) : null })
    case 'wood': return new THREE.MeshStandardMaterial({ ...base, color: realistic ? '#ffffff' : '#8a5a34', roughness: 0.6, map: realistic ? rep(TEX.wood(), 1) : null })
    case 'plywood': return new THREE.MeshStandardMaterial({ ...base, color: realistic ? '#ffffff' : '#c9a774', roughness: 0.75, map: realistic ? rep(TEX.plywood(), 1) : null })
    case 'metal': return new THREE.MeshStandardMaterial({ ...base, color: realistic ? '#ffffff' : '#9ea3a8', roughness: 0.32, metalness: 0.9, map: realistic ? TEX.metal() : null })
    case 'mirror': return new THREE.MeshStandardMaterial({ ...base, color: '#e6e8ea', roughness: 0.04, metalness: 1 })
    case 'glass': return new THREE.MeshPhysicalMaterial({ color, roughness: 0.05, metalness: 0, transmission: realistic ? 0.9 : 0, transparent: true, opacity: Math.min(opacity, realistic ? 1 : 0.35), thickness: 0.02 })
    case 'gauze': return new THREE.MeshStandardMaterial({ color, roughness: 1, transparent: true, opacity: Math.min(opacity, 0.35), side: THREE.DoubleSide, depthWrite: false })
    case 'velour': return new THREE.MeshStandardMaterial({ ...base, color, roughness: 1, map: realistic ? rep(TEX.velour(), 3) : null, side: THREE.DoubleSide })
    case 'concrete': return new THREE.MeshStandardMaterial({ ...base, color: realistic ? '#ffffff' : '#6f7072', roughness: 0.92, map: realistic ? rep(TEX.concrete(), 2) : null })
    case 'carpet': return new THREE.MeshStandardMaterial({ ...base, color: realistic ? '#ffffff' : '#2a2c33', roughness: 1, map: realistic ? rep(TEX.carpet(), 4) : null })
    default: return new THREE.MeshStandardMaterial({ ...base, color, roughness: 0.82, metalness: 0 })
  }
}

// ---------- geometry ----------
/** Map shape-space (u, v, extrude w) into scene axes. */
const basis = (cols: [THREE.Vector3, THREE.Vector3, THREE.Vector3]) => new THREE.Matrix4().makeBasis(...cols)
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1)

export function setGeometry(o: BoxObj): THREE.BufferGeometry[] {
  const { x: w, y: d, z: h } = o.size
  if (o.shape === 'beam-clamp') {
    const jaw = d * .16
    return [
      new THREE.BoxGeometry(w, jaw, h * .65).translate(0, (d - jaw) / 2, h * .15),
      new THREE.BoxGeometry(w, jaw, h * .65).translate(0, -(d - jaw) / 2, h * .15),
      new THREE.BoxGeometry(w, d, h * .2).translate(0, 0, -h * .22),
      new THREE.TorusGeometry(h * .13, h * .04, 8, 20).rotateY(Math.PI / 2).translate(0, 0, -h * .38),
    ]
  }
  if (o.shape === 'i-beam') {
    const flange = h * .08
    return [
      new THREE.BoxGeometry(w, d * .13, h - 2 * flange),
      new THREE.BoxGeometry(w, d, flange).translate(0, 0, (h - flange) / 2),
      new THREE.BoxGeometry(w, d, flange).translate(0, 0, -(h - flange) / 2),
    ]
  }
  if (o.furnitureParts?.length) return o.furnitureParts.map((part) => partGeometry(part, o.size))
  if (hollowDeck(o)) return deckGeometry(o)
  switch (o.shape) {
    case 'cylinder': {
      const g = new THREE.CylinderGeometry(w / 2, w / 2, h, 48)
      g.rotateX(Math.PI / 2)
      g.scale(1, d / Math.max(w, 1e-6), 1)
      return [g]
    }
    case 'wedge': {
      // ramp rising upstage (+Y): profile in (y, z), extruded along x
      const s = new THREE.Shape([new THREE.Vector2(-d / 2, -h / 2), new THREE.Vector2(d / 2, -h / 2), new THREE.Vector2(d / 2, h / 2)])
      const g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false })
      g.applyMatrix4(basis([Y, Z, X]))
      g.translate(-w / 2, 0, 0)
      return [g]
    }
    case 'stairs': {
      const n = Math.max(1, Math.round(o.steps ?? Math.max(2, Math.round(h / 0.18))))
      const out: THREE.BufferGeometry[] = []
      for (let i = 0; i < n; i++) {
        const sh = (h * (i + 1)) / n, sd = d / n
        const g = new THREE.BoxGeometry(w, sd, sh)
        g.translate(0, -d / 2 + sd * (i + 0.5), -h / 2 + sh / 2)
        out.push(g)
      }
      return out
    }
    case 'arch': {
      const ow = w * 0.62, oh = h * 0.82, r = ow / 2
      const s = new THREE.Shape([new THREE.Vector2(-w / 2, -h / 2), new THREE.Vector2(w / 2, -h / 2), new THREE.Vector2(w / 2, h / 2), new THREE.Vector2(-w / 2, h / 2)])
      const hole = new THREE.Path()
      hole.moveTo(-r, -h / 2)
      hole.lineTo(r, -h / 2)
      hole.lineTo(r, -h / 2 + oh - r)
      hole.absarc(0, -h / 2 + oh - r, r, 0, Math.PI, false)
      hole.lineTo(-r, -h / 2)
      s.holes.push(hole)
      const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false, curveSegments: 24 })
      g.applyMatrix4(basis([X, Z, Y.clone().negate()]))
      g.translate(0, d / 2, 0)
      return [g]
    }
    case 'drape': {
      const segs = Math.max(16, Math.min(720, Math.round(w * 12)))
      const g = new THREE.PlaneGeometry(w, h, segs, 1)
      g.rotateX(Math.PI / 2) // into the X–Z plane, facing −Y
      const pos = g.attributes.position as THREE.BufferAttribute
      const folds = Math.max(2, Math.round(w / 0.3))
      for (let i = 0; i < pos.count; i++) pos.setY(i, Math.sin((pos.getX(i) / w + 0.5) * folds * Math.PI * 2) * Math.min(0.08, d / 2) * Math.min(1, Math.max(0, (o.drapeFullness ?? 2) - 1)))
      g.computeVertexNormals()
      return [g]
    }
    case 'outline': {
      if (!o.outline || o.outline.length < 3) return [new THREE.BoxGeometry(w, d, h)]
      const sh = new THREE.Shape(o.outline.map((q) => new THREE.Vector2(q.x * w, q.y * d)))
      const g = new THREE.ExtrudeGeometry(sh, { depth: h, bevelEnabled: false })
      g.translate(0, 0, -h / 2)
      return [g]
    }
    case 'flat':
    case 'box':
    default:
      return [new THREE.BoxGeometry(w, d, h)]
  }
}

const DECK_GALV = new THREE.MeshStandardMaterial({ color: '#b9bec4', metalness: 0.75, roughness: 0.38 })
const DECK_STEEL = new THREE.MeshStandardMaterial({ color: '#2a2c30', metalness: 0.4, roughness: 0.6 })
DECK_GALV.side = DECK_STEEL.side = THREE.DoubleSide

// ---------- imported pictures ----------
const imgCache = new Map<string, THREE.Texture>()
export function useImageTexture(url?: string) {
  const [tex, setTex] = useState<THREE.Texture | null>(() => (url ? imgCache.get(url) ?? null : null))
  useEffect(() => {
    if (!url) { setTex(null); return }
    const hit = imgCache.get(url)
    if (hit) { setTex(hit); return }
    let live = true
    new THREE.TextureLoader().load(url, (t) => {
      t.colorSpace = THREE.SRGBColorSpace
      t.anisotropy = 8
      imgCache.set(url, t)
      if (live) setTex(t)
    })
    return () => { live = false }
  }, [url])
  return tex
}

export function SetPieceMesh({ o, selected, realistic, selColor }: { o: BoxObj; selected: boolean; realistic: boolean; selColor: string }) {
  const geos = useMemo(() => setGeometry(o), [o.shape, o.size.x, o.size.y, o.size.z, o.steps, o.drapeFullness, o.furnitureParts, o.outline, o.deckSystem, o.role])
  const mat = useMemo(() => setMaterial(o.material, o.color, realistic, o.opacity ?? 1), [o.material, o.color, realistic, o.opacity])
  const img = useImageTexture(o.image)
  const sel = useMemo(() => new THREE.MeshStandardMaterial({ color: selColor, roughness: 0.6, transparent: true, opacity: 0.85 }), [selColor])
  const imgMat = useMemo(() => (img ? new THREE.MeshStandardMaterial({ map: img, roughness: 0.85, transparent: true, alphaTest: 0.35, side: THREE.DoubleSide }) : null), [img])
  useEffect(() => () => { geos.forEach((g) => g.dispose()) }, [geos])
  const m = selected ? sel : mat
  const skirtMat = useMemo(() => setMaterial('velour', o.deckSystem?.skirtColour ?? '#121316', realistic, 1), [o.deckSystem?.skirtColour, realistic])
  const furn = useMemo(() => (o.furnitureParts?.length ? mergedParts(o) : null), [o.furnitureParts, o.size.x, o.size.y, o.size.z]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { furn?.forEach((f) => f.geo.dispose()) }, [furn])
  const furnMats = useMemo(() => furn?.map((f) => (f.finish && f.finish !== 'matte' ? finishMaterial(f.finish, f.color ?? o.color, mat, realistic) : f.color ? setMaterial(o.material, f.color, realistic, o.opacity ?? 1) : mat)), [furn, o.material, o.color, o.opacity, realistic, mat])
  const { x: w, y: d, z: h } = o.size
  const faces = o.imageFaces ?? 'front'
  const aspect = artworkAspect(img?.image)
  const fit = o.imageFit === 'stretch' ? 'stretch' : 'contain'
  const frontSize = imageFitSize(w, h, aspect, fit)
  const sideSize = imageFitSize(d, h, aspect, fit)
  const cutout = !!img && o.shape === 'flat'
  const character = o.beatCharacter ?? (!!o.furnitureParts && /^(performer|singer|guitarist|presenter|audience member|seated person|wheelchair user)/i.test(o.name))
  const content = <>

      {!o.projection && (o.artworkSourceId || (o.media && o.media.kind !== 'none')) && <ScreenFace o={o} />}
      {o.projection && <ProjectionMesh screen={o} geometry={geos} />}
      {!cutout && furn && furn.map((f, i) => <mesh key={f.key} geometry={f.geo} material={selected ? sel : furnMats![i]} castShadow={f.finish !== 'glass'} receiveShadow />)}
      {!cutout && !furn && geos.map((g, i) => <mesh key={i} geometry={g} material={selected ? sel : g.userData.part === 'metal' ? (o.deckSystem?.kind === 'layher' ? DECK_GALV : DECK_STEEL) : g.userData.part === 'skirt' ? skirtMat : m} castShadow receiveShadow />)}
      {imgMat && (
        <>
          {/* front (audience side, −Y) */}
          <mesh position={[0, -d / 2 - 0.002, 0]} rotation={[Math.PI / 2, 0, 0]} material={selected ? sel : imgMat} castShadow>
            <planeGeometry args={[...frontSize]} />
          </mesh>
          {(faces === 'front-back' || faces === 'all') && (
            <mesh position={[0, d / 2 + 0.002, 0]} rotation={[Math.PI / 2, Math.PI, 0]} material={imgMat}>
              <planeGeometry args={[...frontSize]} />
            </mesh>
          )}
          {faces === 'all' && (
            <>
              <mesh position={[w / 2 + 0.002, 0, 0]} rotation={[Math.PI / 2, Math.PI / 2, 0]} material={imgMat}><planeGeometry args={[...sideSize]} /></mesh>
              <mesh position={[-w / 2 - 0.002, 0, 0]} rotation={[Math.PI / 2, -Math.PI / 2, 0]} material={imgMat}><planeGeometry args={[...sideSize]} /></mesh>
            </>
          )}
        </>
      )}
  </>
  return character ? <BeatCharacter>{content}</BeatCharacter> : <group>{content}</group>
}

function BeatCharacter({ children }: { children: React.ReactNode }) {
  const group = useRef<THREE.Group>(null)
  useFrame(() => {
    if (!group.current) return
    const pulse = beatVisualPulse()
    group.current.position.z = pulse * .036
    group.current.rotation.y = pulse * .032
  })
  return <group ref={group}>{children}</group>
}

/** Read an image file into a data URL, scaled to fit `max` px, optionally knocking out a flat background. */
export async function loadSetImage(data: Uint8Array, name: string, opts: { max?: number; removeBg?: boolean; tolerance?: number } = {}) {
  const max = opts.max ?? 2048
  const type = /\.png$/i.test(name) ? 'image/png' : /\.webp$/i.test(name) ? 'image/webp' : /\.svg$/i.test(name) ? 'image/svg+xml' : 'image/jpeg'
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type }))
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url })
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight))
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(img.naturalWidth * k))
    c.height = Math.max(1, Math.round(img.naturalHeight * k))
    const g = c.getContext('2d')!
    g.drawImage(img, 0, 0, c.width, c.height)
    if (opts.removeBg) {
      const px = g.getImageData(0, 0, c.width, c.height)
      const d = px.data
      // background = average of the four corners
      const corners = [0, (c.width - 1) * 4, (c.height - 1) * c.width * 4, ((c.height - 1) * c.width + c.width - 1) * 4]
      const bg = [0, 1, 2].map((ch) => corners.reduce((s, i) => s + d[i + ch], 0) / 4)
      const tol = (opts.tolerance ?? 48) ** 2
      for (let i = 0; i < d.length; i += 4) {
        const dist = (d[i] - bg[0]) ** 2 + (d[i + 1] - bg[1]) ** 2 + (d[i + 2] - bg[2]) ** 2
        if (dist < tol) d[i + 3] = 0
        else if (dist < tol * 2) d[i + 3] = Math.min(d[i + 3], Math.round(255 * ((dist - tol) / tol)))
      }
      g.putImageData(px, 0, 0)
    }
    const png = opts.removeBg || type !== 'image/jpeg'
    return { url: c.toDataURL(png ? 'image/png' : 'image/jpeg', 0.9), aspect: c.width / c.height }
  } finally {
    URL.revokeObjectURL(url)
  }
}

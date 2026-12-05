import { fixtureEmitters } from '../library/fixtureEmitters'
import { channelMap, type Role } from '../lib/dmx'
import JSZip from 'jszip'
import * as THREE from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import type { FixtureObj, FixtureType, Project, SceneObj, SpeakerType } from '../lib/types'
import { findSpeaker, findTruss } from '../library/builtin'
import { trussGeometry, ringTrussGeometry, aimFromFocus } from '../views/meshes'
import { arrayGeometry } from '../engine/analysis'

const D2R = Math.PI / 180
const xml = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!)
const n = (v: number, d = 3) => (Math.abs(v) < 1e-9 ? 0 : +v.toFixed(d))

export type ConsoleTarget = 'mvr' | 'ma3' | 'ma2' | 'eos' | 'magicq' | 'hog4' | 'vwx' | 'csv'
export const CONSOLE_TARGETS: { id: ConsoleTarget; label: string; ext: string; detail: string }[] = [
  { id: 'ma3', label: 'grandMA3', ext: 'mvr', detail: 'MVR with GDTF fixture types. In MA3: Menu › Patch › Import › MVR. Fixture IDs, patch and positions come across.' },
  { id: 'ma2', label: 'grandMA2 / MA 3D', ext: 'xml', detail: 'grandMA2 layer XML with AbsolutePosition. Import fixture types first, then Setup › Patch › Import layer (or copy to importexport folder and use Import command).' },
  { id: 'eos', label: 'ETC Eos (Augment3d)', ext: 'mvr', detail: 'MVR for Eos v3.1+ Augment3d: File › Import › My Virtual Rig.' },
  { id: 'magicq', label: 'ChamSys MagicQ', ext: 'mvr', detail: 'MVR for MagicQ v1.9.3+ (Patch › Import MVR). Positions feed MagicVis.' },
  { id: 'hog4', label: 'Hog 4 via Capture', ext: 'mvr', detail: 'MVR handoff for converting the rig and patch to Hog 4 XML in Capture.' },
  { id: 'mvr', label: 'MVR (generic)', ext: 'mvr', detail: 'My Virtual Rig 1.6 – Vectorworks, Capture, Depence, WYSIWYG, Avolites, Onyx and other MVR-capable systems (check your software version).' },
  { id: 'vwx', label: 'Vectorworks / Lightwright data', ext: 'txt', detail: 'Tab-delimited instrument data with standard Spotlight field names.' },
  { id: 'csv', label: 'CSV positions & patch', ext: 'csv', detail: 'Fixture ID, type, mode, universe, address, X/Y/Z mm and rotations – for any console or visualiser that imports spreadsheets.' }
]

// ---------- orientation helpers ----------
/** Fixture rotation matrix in stage space including pan/tilt is NOT baked; MVR wants the mounting orientation only. */
function rotMatrix(o: SceneObj) {
  return new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(o.rot.x * D2R, o.rot.y * D2R, o.rot.z * D2R, 'XYZ'))
}
function mvrMatrix(o: SceneObj) {
  const m = rotMatrix(o).elements // column-major
  const u = [m[0], m[1], m[2]], v = [m[4], m[5], m[6]], w = [m[8], m[9], m[10]]
  const f = (a: number[]) => `{${a.map((x) => n(x, 6)).join(',')}}`
  return `${f(u)}${f(v)}${f(w)}{${n(o.pos.x * 1000)},${n(o.pos.y * 1000)},${n(o.pos.z * 1000)}}`
}
const absAddr = (f: FixtureObj) => (f.address ? (f.universe - 1) * 512 + f.address : 0)
function uuid() {
  return crypto.randomUUID().toUpperCase()
}

// ---------- minimal GDTF (placeholder) for fixture types without a real GDTF file ----------
export function placeholderGdtf(ft: FixtureType): Promise<Uint8Array> {
  const guid = (ft.gdtfGuid && /^[0-9A-F-]{36}$/i.test(ft.gdtfGuid) ? ft.gdtfGuid : uuid()).toUpperCase()
  const attrs = new Set<string>()
  const pretty = new Map<string, string>()
  const customFx = ft.id.startsWith('effect:')
  const standard: Partial<Record<Role, string>> = { red: 'ColorAdd_R', green: 'ColorAdd_G', blue: 'ColorAdd_B',
    white: 'ColorAdd_W', amber: 'ColorAdd_A', dimmer: 'Dimmer', pan: 'Pan', tilt: 'Tilt', zoom: 'Zoom', shutter: 'Shutter1', cto: 'CTC' }
  const geometryPosition = (x: number, y: number, z: number) =>
    `{1,0,0,${x}}{0,1,0,${y}}{0,0,1,${z}}{0,0,0,1}`
  const modes = ft.modes.map((m, modeIndex) => {
    const root = 'Body' + (modeIndex + 1)
    const map = channelMap(ft, m.name)
    const optics = fixtureEmitters(ft, m.name)
    const addressMap = new Map<number, { attribute: string; geometry: string; offsets: number[] }>()
    const used = new Set<number>()
    const add = (geometry: string, attribute: string, offsets: number[]) => {
      addressMap.set(offsets[0], { attribute, geometry, offsets })
      offsets.forEach((offset) => used.add(offset))
      attrs.add(attribute)
    }
    const assign = (geometry: string, roles: typeof map.roles) => {
      for (const [role, offset] of Object.entries(roles)) {
        const attribute = standard[role as Role]
        if (!attribute || used.has(offset)) continue
        const low = roles[(role + 'Fine') as Role]
        add(geometry, attribute, low == null ? [offset] : [offset, low])
      }
    }
    if (!customFx) {
      map.pixels.forEach(({ roles }, i) => assign(root + 'Beam' + (i + 1), roles))
      assign(root, map.roles)
    }
    for (let i = 0; i < m.footprint; i++) if (!used.has(i)) {
      const attribute = customFx ? `FX${modeIndex + 1}Channel${i + 1}` : 'Channel' + (i + 1)
      if (customFx) pretty.set(attribute, m.channels?.[i] ?? 'Channel ' + (i + 1))
      add(root, attribute, [i])
    }
    const geometry = `<Geometry Name="${root}" Model="Body" Position="${geometryPosition(0, 0, 0)}">${(customFx ? [] : optics).map((emitter, index) => {
      const { x, y, z } = emitter.offset
      return `<Beam Name="${root}Beam${index + 1}" Position="${geometryPosition(x, y, z - ft.dims.h / 2)}" LampType="LED" BeamAngle="${ft.beamAngle ?? 25}" BeamRadius="${emitter.radius ?? .05}" BeamType="${emitter.glowOnly ? 'Glow' : 'Wash'}"/>`
    }).join('')}</Geometry>`
    return { name: m.name, root, geometry, channels: [...addressMap.values()].sort((a, b) => a.offsets[0] - b.offsets[0]) }
  })
  const desc = `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<GDTF DataVersion="1.2">
  <FixtureType Name="${xml(ft.shortName || ft.name)}" ShortName="${xml(ft.shortName || ft.name)}" LongName="${xml(ft.name)}" Manufacturer="${xml(ft.manufacturer)}" Description="Placeholder generated by OpenRig Studio – replace with the manufacturer GDTF" FixtureTypeID="${guid}" Thumbnail="" RefFT="" CanHaveChildren="Yes">
    <AttributeDefinitions>
      <ActivationGroups/>
      <FeatureGroups><FeatureGroup Name="Control" Pretty="Control"><Feature Name="Control"/></FeatureGroup></FeatureGroups>
      <Attributes>${[...attrs].map((a) => `<Attribute Name="${xml(a)}" Pretty="${xml(pretty.get(a) ?? a.slice(0, 12))}" Feature="Control.Control" PhysicalUnit="None"/>`).join('')}</Attributes>
    </AttributeDefinitions>
    <Wheels/>
    <PhysicalDescriptions><Properties><Weight Value="${ft.weightKg}"/></Properties></PhysicalDescriptions>
    <Models><Model Name="Body" Length="${ft.dims.w}" Width="${ft.dims.d}" Height="${ft.dims.h}" PrimitiveType="Cube"/></Models>
    <Geometries>${modes.map((m) => m.geometry).join('')}</Geometries>
    <DMXModes>${modes.map((m) =>
      `<DMXMode Name="${xml(m.name)}" Geometry="${m.root}"><DMXChannels>${m.channels.map(({ attribute, geometry, offsets }) => {
        const count = offsets.length
        return `<DMXChannel DMXBreak="1" Offset="${offsets.map((offset) => offset + 1).join(',')}" InitialFunction="${geometry}_${attribute}.${attribute}.${attribute} 1" Geometry="${geometry}"><LogicalChannel Attribute="${attribute}"><ChannelFunction Name="${attribute} 1" Attribute="${attribute}" DMXFrom="0/${count}" Default="0/${count}" PhysicalFrom="0" PhysicalTo="1"/></LogicalChannel></DMXChannel>`
      }).join('')}</DMXChannels><Relations/><FTMacros/></DMXMode>`).join('')}
    </DMXModes>
    <Revisions><Revision Text="OpenRig placeholder" Date="${new Date().toISOString().slice(0, 19)}" UserID="0"/></Revisions>
    <FTPresets/><Protocols/>
  </FixtureType>
</GDTF>`
  const z = new JSZip()
  z.file('description.xml', desc)
  return z.generateAsync({ type: 'uint8array' })
}

async function gdtfFor(ft: FixtureType): Promise<{ file: string; data: Uint8Array; placeholder: boolean }> {
  const base = `${ft.manufacturer}@${ft.shortName || ft.name}`.replace(/[^\w@\-. ()]+/g, '_')
  if (ft.gdtfPath) {
    try {
      return { file: `${base}.gdtf`, data: await window.api.readFile(ft.gdtfPath), placeholder: false }
    } catch {
      /* fall through */
    }
  }
  return { file: `${base}.gdtf`, data: await placeholderGdtf(ft), placeholder: true }
}

function glbOf(obj: THREE.Object3D): Promise<ArrayBuffer> {
  // MVR glTF geometry: glTF is Y-up; wrap so stage Z-up content is stored correctly
  const wrap = new THREE.Group()
  wrap.rotation.x = -Math.PI / 2
  wrap.add(obj)
  return new Promise((res, rej) => new GLTFExporter().parse(wrap, (r) => res(r as ArrayBuffer), rej, { binary: true }))
}

export async function exportMVR(p: Project, userSpeakers: SpeakerType[], target: ConsoleTarget, includeFocus = true) {
  const zip = new JSZip()
  const usedTypes = new Map<string, { file: string; mode: (f: FixtureObj) => string; placeholder: boolean }>()
  const notes: string[] = []
  for (const f of p.objects) {
    if (f.kind !== 'fixture' || usedTypes.has(f.typeId)) continue
    const ft = p.fixtureTypes[f.typeId]
    if (!ft) continue
    const g = await gdtfFor(ft)
    const filename = zip.file(g.file) ? g.file.replace(/\.gdtf$/i, '-' + toUuid(ft.id).slice(0, 8) + '.gdtf') : g.file
    zip.file(filename, g.data)
    usedTypes.set(f.typeId, { file: filename, mode: (x) => x.mode, placeholder: g.placeholder })
    if (g.placeholder) notes.push(`${ft.manufacturer} ${ft.name}: generated GDTF with the available geometry and channel data. Use the original profile for full console attributes.`)
  }
  const focuses = new Map(p.objects.filter((object) => object.kind === 'focus').map((object) => [object.id, object]))
  const positions = new Map<string, string>()
  const layers = new Map<string, string[]>()
  const push = (layer: string, s: string) => layers.set(layer, [...(layers.get(layer) ?? []), s])
  const geomFiles: Record<string, ArrayBuffer> = {}
  for (const o of p.objects) {
    if (o.kind === 'fixture') {
      const t = usedTypes.get(o.typeId)
      if (!t) continue
      const focusXml = includeFocus && o.focusId && focuses.has(o.focusId) ? `<Focus>${focusUuid(focuses.get(o.focusId)!)}</Focus>` : ''
      const position = o.position?.trim()
      if (position && !positions.has(position)) positions.set(position, toUuid('position:' + position))
      const positionXml = position ? `<Position>${positions.get(position)}</Position>` : ''
      push(
        o.layer,
        `<Fixture name="${xml(o.name)}" uuid="${toUuid(o.id)}"><Matrix>${mvrMatrix(o)}</Matrix><GDTFSpec>${xml(t.file)}</GDTFSpec><GDTFMode>${xml(o.mode)}</GDTFMode>${focusXml}${positionXml}<FixtureID>${o.fid}</FixtureID><FixtureIDNumeric>${o.fid}</FixtureIDNumeric><UnitNumber>${o.unit}</UnitNumber><CustomId>${o.fid}</CustomId><Addresses><Address break="0">${absAddr(o)}</Address></Addresses><Color>${hexToCIE(o.beamColor)}</Color><CastShadow>false</CastShadow></Fixture>`
      )
    } else if (o.kind === 'focus') {
      if (includeFocus) push(o.layer, `<FocusPoint uuid="${focusUuid(o)}" name="${xml(o.name)}"><Matrix>${mvrMatrix(o)}</Matrix></FocusPoint>`)
    } else if (o.kind === 'truss') {
      const key = `truss_${o.piece ?? "straight"}_${o.typeId}_${Math.round(o.length * 1000)}.glb`
      if (!geomFiles[key]) geomFiles[key] = await glbOf(new THREE.Mesh((o.piece === 'ring' ? ringTrussGeometry(o.typeId, o.ringDiameter ?? 4, 'chords', 8) : trussGeometry(o.typeId, o.length, 'chords', 8).clone()), new THREE.MeshStandardMaterial({ color: '#c0c0c0' })))
      push(o.layer, `<Truss uuid="${toUuid(o.id)}" name="${xml(o.name)} (${xml(findTruss(o.typeId).model)})"><Matrix>${mvrMatrix(o)}</Matrix><Geometries><Geometry3D fileName="${key}"/></Geometries></Truss>`)
    } else if (o.kind === 'speaker') {
      const key = `pa_${o.id}.glb`
      const g = arrayGeometry(o, userSpeakers)
      const grp = new THREE.Group()
      const t = findSpeaker(o.typeId, userSpeakers)
      g.els.forEach((e) => {
        const box = new THREE.Mesh(new THREE.BoxGeometry(t.dims.w, t.dims.d, t.dims.h), new THREE.MeshStandardMaterial({ color: '#222' }))
        const pivot = new THREE.Group()
        pivot.position.set(e.top.x, e.top.y, o.stack ? -e.top.z : e.top.z)
        pivot.rotation.x = e.angle * D2R
        box.position.set(0, t.dims.d / 2, -t.dims.h / 2)
        pivot.add(box)
        grp.add(pivot)
      })
      geomFiles[key] = await glbOf(grp)
      push(o.layer, `<SceneObject uuid="${toUuid(o.id)}" name="${xml(o.name)}"><Matrix>${mvrMatrix(o)}</Matrix><Geometries><Geometry3D fileName="${key}"/></Geometries></SceneObject>`)
    } else if (o.kind === 'box') {
      const key = `box_${o.id}.glb`
      geomFiles[key] = await glbOf(new THREE.Mesh(new THREE.BoxGeometry(o.size.x, o.size.y, o.size.z), new THREE.MeshStandardMaterial({ color: o.color })))
      push(o.layer, `<SceneObject uuid="${toUuid(o.id)}" name="${xml(o.name)}"><Matrix>${mvrMatrix(o)}</Matrix><Geometries><Geometry3D fileName="${key}"/></Geometries></SceneObject>`)
    }
  }
  for (const [k, v] of Object.entries(geomFiles)) zip.file(k, v)
  const scene = `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<GeneralSceneDescription verMajor="1" verMinor="6" provider="OpenRig Studio" providerVersion="0.1">
  <UserData><Data provider="OpenRig Studio" ver="0.1"><Target>${target}</Target></Data></UserData>
  <Scene>
    <AUXData>${[...positions].map(([name, id]) => `<Position uuid="${id}" name="${xml(name)}"/>`).join('')}</AUXData>
    <Layers>${[...layers.entries()].map(([name, items]) => `
      <Layer name="${xml(name)}" uuid="${uuid()}"><ChildList>${items.join('')}</ChildList></Layer>`).join('')}
    </Layers>
  </Scene>
</GeneralSceneDescription>`
  zip.file('GeneralSceneDescription.xml', scene)
  return { data: await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' }), notes }
}

export function focusUuid(focus: { id: string; consoleUuid?: string }) {
  const hex = focus.consoleUuid?.replace(/[^a-f0-9]/gi, '')
  return hex?.length === 32 ? [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-').toUpperCase() : toUuid(focus.id)
}

export function toUuid(id: string) {
  // deterministic UUID from object id so re-exports keep identity
  let h1 = 0x811c9dc5, h2 = 0x01000193
  for (const c of id) {
    h1 = Math.imul(h1 ^ c.charCodeAt(0), 16777619) >>> 0
    h2 = Math.imul(h2 ^ c.charCodeAt(0), 2246822519) >>> 0
  }
  const hex = (h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0') + ((h1 ^ h2) >>> 0).toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0')).slice(0, 32)
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`.toUpperCase()
}

function hexToCIE(hex: string) {
  const c = new THREE.Color(hex)
  const lin = [c.r, c.g, c.b]
  const X = lin[0] * 0.4124 + lin[1] * 0.3576 + lin[2] * 0.1805
  const Y = lin[0] * 0.2126 + lin[1] * 0.7152 + lin[2] * 0.0722
  const Z = lin[0] * 0.0193 + lin[1] * 0.1192 + lin[2] * 0.9505
  const s = X + Y + Z || 1
  return `${(X / s).toFixed(6)},${(Y / s).toFixed(6)},${(Y * 100).toFixed(6)}`
}

// ---------- grandMA2 / MA 3D layer XML ----------
export function exportMA2(p: Project, typeNumbers: Record<string, number>, layerName = 'OpenRig') {
  const fx = p.objects.filter((o): o is FixtureObj => o.kind === 'fixture').sort((a, b) => a.fid - b.fid)
  const focus = Object.fromEntries(p.objects.filter((o) => o.kind === 'focus').map((f) => [f.id, f]))
  const items = fx
    .map((f, i) => {
      const ft = p.fixtureTypes[f.typeId]
      const no = typeNumbers[f.typeId] ?? 2
      const aim = f.focusId && focus[f.focusId] ? aimFromFocus(f, focus[f.focusId].pos) : null
      return `		<Fixture index="${i}" name="${xml(f.name)}" fixture_id="${f.fid}">
			<FixtureType name="${xml(`${no} ${ft?.shortName || ft?.name || 'Fixture'} ${f.mode}`)}">
				<No>${no}</No>
			</FixtureType>
			<SubFixture index="0" react_to_grandmaster="true" color="ffffff">
				<Patch>
					<Address>${absAddr(f)}</Address>
				</Patch>
				<AbsolutePosition>
					<Location x="${n(f.pos.x)}" y="${n(f.pos.y)}" z="${n(f.pos.z)}" />
					<Rotation x="${n(f.rot.x)}" y="${n(f.rot.y)}" z="${n(f.rot.z)}" />
					<Scaling x="1" y="1" z="1" />
				</AbsolutePosition>${aim ? `
				<!-- focus: pan ${aim.pan.toFixed(1)} tilt ${aim.tilt.toFixed(1)} -->` : ''}
			</SubFixture>
		</Fixture>`
    })
    .join('\n')
  return `<?xml version="1.0" encoding="utf-8"?>
<MA xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns="http://schemas.malighting.de/grandma2/xml/MA" xsi:schemaLocation="http://schemas.malighting.de/grandma2/xml/MA http://schemas.malighting.de/grandma2/xml/3.9.60/MA.xsd" major_vers="3" minor_vers="9" stream_vers="60">
	<Info datetime="${new Date().toISOString().slice(0, 19)}" showfile="${xml(p.name)}" />
	<Layer index="1" name="${xml(layerName)}">
${items}
	</Layer>
</MA>
`
}

// ---------- Vectorworks / Lightwright ----------
export function exportVWX(p: Project) {
  const effects = new Map(p.objects.filter((o) => o.kind === 'box').map((o) => [o.id, o]))
  const head = ['Instrument Type', 'Manufacturer', 'Position', 'Unit Number', 'Purpose', 'Color', 'Channel', 'Universe', 'Address', 'DMX Footprint', 'Mode', 'Wattage', 'Weight', 'X Location', 'Y Location', 'Z Location', 'X Rotation', 'Y Rotation', 'Z Rotation', 'Fixture ID']
  const rows = p.objects
    .filter((o): o is FixtureObj => o.kind === 'fixture')
    .map((f) => {
      const ft = p.fixtureTypes[f.typeId]
      const fp = ft?.modes.find((m) => m.name === f.mode)?.footprint ?? 1
      return [ft?.shortName || ft?.name, ft?.manufacturer, f.position ?? '', f.unit, f.purpose ?? '', f.color ?? '', f.channel ?? f.fid, f.universe, f.address, fp, f.mode, (f.effectFixtureFor ? effects.get(f.effectFixtureFor)?.powerW : f.powerW ?? ft?.powerW) ?? '', (f.effectFixtureFor ? effects.get(f.effectFixtureFor)?.weightKg : ft?.weightKg) ?? '', Math.round(f.pos.x * 1000), Math.round(f.pos.y * 1000), Math.round(f.pos.z * 1000), n(f.rot.x), n(f.rot.y), n(f.rot.z), f.fid]
    })
  return [head, ...rows].map((r) => r.map((c) => String(c ?? '').replace(/\t/g, ' ')).join('\t')).join('\r\n')
}

export function exportCSV(p: Project) {
  const effects = new Map(p.objects.filter((o) => o.kind === 'box').map((o) => [o.id, o]))
  const includeFx = p.objects.some((o) => o.kind === 'fixture' && !!o.effectFixtureFor)
  const head = ['FixtureID', 'Name', 'Manufacturer', 'Type', 'Mode', 'Footprint', 'Universe', 'Address', 'AbsoluteAddress', 'X_mm', 'Y_mm', 'Z_mm', 'RotX', 'RotY', 'RotZ', 'Pan', 'Tilt', 'Position', 'Unit', 'Purpose', 'Colour', 'Layer', 'GDTF_GUID', 'Focus_UUID']
  if (includeFx) head.push('FX_Channel_Names', 'FX_Power_W', 'FX_Power_Circuit')
  const focus = Object.fromEntries(p.objects.filter((o) => o.kind === 'focus').map((f) => [f.id, f]))
  const q = (v: unknown) => {
    const s = String(v ?? '')
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const rows = p.objects
    .filter((o): o is FixtureObj => o.kind === 'fixture')
    .map((f) => {
      const ft = p.fixtureTypes[f.typeId]
      const fp = ft?.modes.find((m) => m.name === f.mode)?.footprint ?? 1
      const aim = f.focusId && focus[f.focusId] ? aimFromFocus(f, focus[f.focusId].pos) : { pan: f.pan, tilt: f.tilt }
      const effect = f.effectFixtureFor ? effects.get(f.effectFixtureFor) : undefined
      const columns = includeFx ? [effect && ft?.modes.find((mode) => mode.name === f.mode)?.channels?.map((name, i) => `${i + 1}: ${name}`).join('; '), effect?.powerW, effect?.circuit] : []
      return [f.fid, f.name, ft?.manufacturer, ft?.name, f.mode, fp, f.universe, f.address, absAddr(f), Math.round(f.pos.x * 1000), Math.round(f.pos.y * 1000), Math.round(f.pos.z * 1000), n(f.rot.x), n(f.rot.y), n(f.rot.z), n(aim.pan, 1), n(aim.tilt, 1), f.position, f.unit, f.purpose, f.color, f.layer, ft?.gdtfGuid, f.focusId && focus[f.focusId] ? focusUuid(focus[f.focusId]) : '', ...columns]
    })
  return [head, ...rows].map((r) => r.map(q).join(',')).join('\r\n')
}

// ---------- MVR import (fixtures, focus points) ----------
export async function importMVR(data: Uint8Array, p: Project): Promise<{ objects: SceneObj[]; types: FixtureType[]; skipped: number }> {
  const { XMLParser } = await import('fast-xml-parser')
  const { parseGdtf } = await import('../library/gdtf')
  const { makeFixture, makeFocus } = await import('../lib/store')
  const zip = await JSZip.loadAsync(data)
  const sceneFile = zip.file('GeneralSceneDescription.xml')
  if (!sceneFile) throw new Error('Not an MVR file')
  const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '' })
  const doc = parser.parse(await sceneFile.async('string'))
  const types = new Map<string, FixtureType>()
  for (const name of Object.keys(zip.files).filter((f) => f.toLowerCase().endsWith('.gdtf'))) {
    try {
      const data = await zip.file(name)!.async('uint8array')
      const ft = await parseGdtf(data)
      if (typeof window !== 'undefined' && window.api?.gdtfImport) {
        ft.gdtfPath = await window.api.gdtfImport(name, data).catch(() => undefined)
      }
      types.set(name, ft)
    } catch {
      /* skip */
    }
  }
  const objects: SceneObj[] = []
  const focusIds = new Map<string, string>()
  const pendingFocus: { fixture: FixtureObj; raw: string }[] = []
  const normalizeUuid = (value: unknown) => String(value ?? '').replace(/[^a-f0-9]/gi, '').toLowerCase()
  const aux = doc.GeneralSceneDescription?.Scene?.AUXData?.Position
  const positions = new Map<string, string>((Array.isArray(aux) ? aux : aux ? [aux] : []).map((a: { uuid: string; name: string }) => [normalizeUuid(a.uuid), a.name]))
  let skipped = 0
  const tmpProject: Project = { ...p, fixtureTypes: { ...p.fixtureTypes } }
  types.forEach((t) => (tmpProject.fixtureTypes[t.id] = t))
  const parseMatrix = (m?: string) => {
    if (!m) return { pos: { x: 0, y: 0, z: 0 }, rot: { x: 0, y: 0, z: 0 } }
    const nums = (m.match(/-?[\d.eE+-]+/g) ?? []).map(Number)
    const [ux, uy, uz, vx, vy, vz, wx, wy, wz, ox, oy, oz] = nums
    const mat = new THREE.Matrix4().set(ux, vx, wx, 0, uy, vy, wy, 0, uz, vz, wz, 0, 0, 0, 0, 1)
    const e = new THREE.Euler().setFromRotationMatrix(mat, 'XYZ')
    return { pos: { x: ox / 1000, y: oy / 1000, z: oz / 1000 }, rot: { x: e.x / D2R, y: e.y / D2R, z: e.z / D2R } }
  }
  const walk = (node: unknown, layer: string) => {
    if (!node || typeof node !== 'object') return
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      const arr = Array.isArray(v) ? v : [v]
      if (k === 'Fixture') {
        for (const f of arr as Record<string, unknown>[]) {
          const spec = String(f.GDTFSpec ?? '')
          const t = types.get(spec) ?? types.get(spec + '.gdtf')
          const { pos, rot } = parseMatrix(f.Matrix as string)
          if (!t) {
            skipped++
            continue
          }
          const addr = Number((f.Addresses as Record<string, unknown>)?.Address && typeof (f.Addresses as Record<string, unknown>).Address === 'object' ? ((f.Addresses as Record<string, Record<string, unknown>>).Address['#text']) : (f.Addresses as Record<string, unknown>)?.Address) || 0
          const fx = makeFixture(tmpProject, t.id, pos, {
            fid: Number(f.FixtureID) || undefined,
            unit: Number(f.UnitNumber) || 1,
            universe: addr ? Math.floor((addr - 1) / 512) + 1 : 1,
            address: addr ? ((addr - 1) % 512) + 1 : 0,
            mode: String(f.GDTFMode ?? t.modes[0]?.name),
            layer
          })
          const importedUuid = normalizeUuid(f.uuid)
          if (importedUuid.length === 32) fx.consoleUuid = importedUuid
          fx.rot = rot
          fx.name = String(f.name ?? fx.name)
          fx.position = positions.get(normalizeUuid(f.Position)) ?? fx.position
          if (f.Focus) pendingFocus.push({ fixture: fx, raw: normalizeUuid(f.Focus) })
          objects.push(fx)
          tmpProject.objects = [...tmpProject.objects, fx]
        }
      } else if (k === 'FocusPoint') {
        for (const f of arr as Record<string, unknown>[]) {
          const focus = { ...makeFocus(parseMatrix(f.Matrix as string).pos, String(f.name ?? 'FP')), layer }
          const id = normalizeUuid(f.uuid)
          if (id.length === 32) { focus.consoleUuid = id; focusIds.set(id, focus.id) }
          objects.push(focus)
        }
      } else if (k === 'Layer') {
        for (const l of arr as Record<string, unknown>[]) walk(l, String(l.name ?? 'Layer'))
      } else if (typeof v === 'object') walk(v, layer)
    }
  }
  walk(doc.GeneralSceneDescription?.Scene, 'Lighting')
  for (const { fixture, raw } of pendingFocus) fixture.focusId = focusIds.get(raw)
  return { objects, types: [...types.values()], skipped }
}

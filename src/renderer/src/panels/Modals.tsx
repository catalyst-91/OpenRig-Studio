import { dxfLink, fingerprint } from '../engine/references'
import { ShackleCalc } from './ShackleCalc'
import type { Analysis } from '../engine/analysis'
import { shareSheetScale, siblingSheets } from '../engine/venueDrawing'
import { LidarImport } from './LidarImport'
import { InterfaceSettings } from './InterfaceSettings'
import { evidenceKind } from '../engine/venueEvidence'
import { identifyNativeDrawing, nativeDrawingSources, type NativeDrawingKind } from '../library/nativeDrawing'
import { importMVR } from '../export/console'
import { fixtureForProject } from '../library/specRegistry'
import { saveRestorePoint } from '../lib/restorePoints'
import { offerLedSupport } from './VenueRigging'
import { mergeGdtfFiles } from '../library/gdtf'
import { useEffect, useMemo, useState } from 'react'
import { useStore, makeTruss, makeHoist, makeFixture, makeArray, makeBox, uid } from '../lib/store'
import type { HitchStyle, SceneObj, SlingMaterial, Underlay, Vec3 } from '../lib/types'
import { GENERIC_FIXTURES, HOIST_TYPES, SPEAKER_TYPES, TRUSS_TYPES, findSpeaker, findTruss } from '../library/builtin'
import { cataloguePart, publishedModeFactor } from '../library/structuralDb'
import { SlingSelect } from './SlingSelect'
import { HITCHES, SLING_MATERIALS, apexFromLegs, legTensionFactor, modeFactor, solveBridle, steelMakeUp } from '../engine/rigmath'
import { SPAN_CASES, SPAN_SUPPORTS, aluminiumEI, allowableForSpan, solveBeam, type SpanLoadCase, type SpanSupport } from '../engine/beam'
import { TIERS, type MachineProfile } from '../engine/perf'
import { openPdf, pdfPageUnderlay, parseDxf, dxfUnderlay, imageSheetUnderlay, type PdfInfo, type DxfInfo } from '../library/underlay'
import { dxfLayerRole, dxfVenueDrawing, looksLikeVenuePlan } from '../library/dxfVenue'
import { autoSplay } from '../engine/acoustics'
import { arrayPickPoints, balancedPickOffset } from '../engine/analysis'
import { defaultRig } from '../library/hardware'
import { Field, MM, Modal, Num, mmTxt } from './ui'

// ======================= Rigging calculator =======================
export function RigCalcModal({ analysis }: { analysis: Analysis }) {
  const set = useStore((s) => s.set)
  const [tab, setTab] = useState<'bridle' | 'sling' | 'span' | 'steel' | 'shackle'>('bridle')
  return (
    <Modal title="Rigging Calculator" wide onClose={() => set({ showRigCalc: false })}>
      <div className="tabs">
        {(['bridle', 'sling', 'span', 'steel', 'shackle'] as const).map((t) => (
          <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{{ bridle: 'Bridle (2-leg)', sling: 'Slings & hitches', span: 'Truss span', steel: 'Steel make-up', shackle: 'Shackles' }[t]}</button>
        ))}
      </div>
      {tab === 'bridle' && <BridleCalc />}
      {tab === 'sling' && <SlingCalc />}
      {tab === 'span' && <SpanCalc />}
      {tab === 'steel' && <SteelCalc />}
      {tab === 'shackle' && <ShackleCalc analysis={analysis} />}
      <p className="hint" style={{ marginTop: 12 }}>Planning tool. Results must be checked by a competent rigger against certified equipment data and venue limits.</p>
    </Modal>
  )
}

function BridleCalc() {
  const [a, setA] = useState<Vec3>({ x: 0, y: 0, z: 20 })
  const [b, setB] = useState<Vec3>({ x: 6, y: 0, z: 20 })
  const [mode, setMode] = useState<'apex' | 'legs'>('apex')
  const [apex, setApex] = useState<Vec3>({ x: 2.4, y: 0, z: 17 })
  const [legs, setLegs] = useState({ la: 4, lb: 4.5 })
  const [load, setLoad] = useState(500)
  const [wll, setWll] = useState(2000)
  const ap = mode === 'apex' ? apex : apexFromLegs(a, b, legs.la, legs.lb)
  const r = ap ? solveBridle([a, b], ap, load) : null
  const span = Math.hypot(b.x - a.x, b.y - a.y)
  const P = (v: Vec3, s: (v: Vec3) => void) => (
    <div className="xyz"><MM value={v.x} onChange={(x) => s({ ...v, x })} /><MM value={v.y} onChange={(y) => s({ ...v, y })} /><MM value={v.z} onChange={(z) => s({ ...v, z })} /></div>
  )
  return (
    <div className="cols2">
      <div>
        <Field label="Anchor A (X Y Z)">{P(a, setA)}</Field>
        <Field label="Anchor B (X Y Z)">{P(b, setB)}</Field>
        <div className="kv" style={{ marginBottom: 8 }}><span>Beam spacing</span><span>{mmTxt(span)}</span></div>
        <Field label="Solve for">
          <div className="seg"><button className={mode === 'apex' ? 'on' : ''} onClick={() => setMode('apex')}>Leg lengths from apex</button><button className={mode === 'legs' ? 'on' : ''} onClick={() => setMode('legs')}>Apex from leg lengths</button></div>
        </Field>
        {mode === 'apex' ? <Field label="Apex (X Y Z)">{P(apex, setApex)}</Field> : (
          <>
            <Field label="Leg A length"><MM value={legs.la} onChange={(la) => setLegs({ ...legs, la })} /></Field>
            <Field label="Leg B length"><MM value={legs.lb} onChange={(lb) => setLegs({ ...legs, lb })} /></Field>
          </>
        )}
        <Field label="Load at apex"><Num value={load} unit="kg" onChange={setLoad} /></Field>
        <Field label="Leg WLL"><Num value={wll} unit="kg" onChange={setWll} /></Field>
      </div>
      <div className="card result">
        {!ap || !r ? <p className="bad">Those leg lengths can't reach. Check the anchor spacing.</p> : (
          <>
            <h5>Result</h5>
            <svg width="100%" viewBox="-20 -10 340 200" style={{ background: '#101215', marginBottom: 8 }}>
              {(() => {
                const xs = [a.x, b.x, ap.x], zs = [a.z, b.z, ap.z]
                const minX = Math.min(...xs) - 0.5, maxX = Math.max(...xs) + 0.5, maxZ = Math.max(...zs) + 0.3, minZ = Math.min(...zs) - 0.8
                const s = Math.min(300 / (maxX - minX), 170 / (maxZ - minZ))
                const X = (x: number) => (x - minX) * s, Z = (z: number) => (maxZ - z) * s
                return (
                  <>
                    <line x1={X(a.x)} y1={Z(a.z)} x2={X(ap.x)} y2={Z(ap.z)} stroke="#d9a441" strokeWidth={2} />
                    <line x1={X(b.x)} y1={Z(b.z)} x2={X(ap.x)} y2={Z(ap.z)} stroke="#d9a441" strokeWidth={2} />
                    <line x1={X(ap.x)} y1={Z(ap.z)} x2={X(ap.x)} y2={Z(ap.z) + 30} stroke="#8b939e" strokeDasharray="3 2" />
                    <rect x={X(a.x) - 12} y={Z(a.z) - 6} width={24} height={6} fill="#5a6270" />
                    <rect x={X(b.x) - 12} y={Z(b.z) - 6} width={24} height={6} fill="#5a6270" />
                    <circle cx={X(ap.x)} cy={Z(ap.z)} r={4} fill="#3d8bd9" />
                    <text x={X(ap.x) + 6} y={Z(ap.z) + 4} fontSize={10} fill="#d5d9df">{r.includedAngle.toFixed(1)}°</text>
                    <text x={X(ap.x) + 4} y={Z(ap.z) + 42} fontSize={10} fill="#8b939e">{load} kg</text>
                  </>
                )
              })()}
            </svg>
            <table className="grid-table">
              <thead><tr><th></th><th className="num">Leg A</th><th className="num">Leg B</th></tr></thead>
              <tbody>
                <tr><td>Length (pin–pin)</td><td className="num">{mmTxt(r.legs[0].length)}</td><td className="num">{mmTxt(r.legs[1].length)}</td></tr>
                <tr><td>From vertical</td><td className="num">{r.legs[0].angleFromVertical.toFixed(2)}°</td><td className="num">{r.legs[1].angleFromVertical.toFixed(2)}°</td></tr>
                <tr><td>From horizontal</td><td className="num">{r.legs[0].angleFromHorizontal.toFixed(2)}°</td><td className="num">{r.legs[1].angleFromHorizontal.toFixed(2)}°</td></tr>
                <tr><td>Tension</td><td className={`num ${r.legs[0].tensionKg > wll ? 'bad' : ''}`}>{r.legs[0].tensionKg.toFixed(1)} kg</td><td className={`num ${r.legs[1].tensionKg > wll ? 'bad' : ''}`}>{r.legs[1].tensionKg.toFixed(1)} kg</td></tr>
                <tr><td>Vertical on beam</td><td className="num">{r.legs[0].verticalKg.toFixed(1)} kg</td><td className="num">{r.legs[1].verticalKg.toFixed(1)} kg</td></tr>
                <tr><td>Horizontal on beam</td><td className="num">{r.legs[0].horizontalKg.toFixed(1)} kg</td><td className="num">{r.legs[1].horizontalKg.toFixed(1)} kg</td></tr>
                <tr><td>Apex</td><td className="num" colSpan={2}>X {Math.round(ap.x * 1000)}  Y {Math.round(ap.y * 1000)}  Z {Math.round(ap.z * 1000)}</td></tr>
                <tr><td>Included angle</td><td className={`num ${r.includedAngle > 120 ? 'bad' : r.includedAngle > 90 ? 'warn' : ''}`} colSpan={2}>{r.includedAngle.toFixed(2)}°</td></tr>
              </tbody>
            </table>
            {r.warnings.map((w, i) => <p key={i} className="warn" style={{ fontSize: 11.5 }}>{w}</p>)}
          </>
        )}
      </div>
    </div>
  )
}

function SlingCalc() {
  const [partId, setPart] = useState<string>()
  const [material, setMaterial] = useState<SlingMaterial>('roundsling')
  const [style, setStyle] = useState<HitchStyle>('basket-wrap')
  const [wll, setWll] = useState(1000)
  const [angle, setAngle] = useState(30)
  const [load, setLoad] = useState(600)
  const part = cataloguePart(partId), published = publishedModeFactor(part, style, angle)
  const legs = style === 'bridle2' || style === 'basket' || style === 'basket-wrap' || (part && style.startsWith('bridle')) ? 2 : style === 'bridle3' ? 3 : style === 'bridle4' ? 3 : 1
  const mf = published ?? (part ? { factor: 0, note: 'The maker gives no factor for this hitch' } : modeFactor(style, material, angle))
  const assembly = wll * mf.factor
  const legT = legs > 1 ? load * legTensionFactor(legs, angle) : load
  return (
    <div className="cols2">
      <div>
        <SlingSelect value={partId} onChange={(next) => { setPart(next.partId); if (next.wllKg) setWll(next.wllKg); if (next.material) setMaterial(next.material) }} />
        <Field label="Material"><select value={material} onChange={(e) => { setMaterial(e.target.value as SlingMaterial); setPart(undefined) }}>{Object.entries(SLING_MATERIALS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="Hitch"><select value={style} onChange={(e) => setStyle(e.target.value as HitchStyle)}>{Object.entries(HITCHES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="Sling WLL (straight)"><Num value={wll} unit="kg" onChange={(v) => { setWll(v); setPart(undefined) }} /></Field>
        {(style.startsWith('basket') || style.startsWith('bridle')) && <Field label="Angle from vertical"><Num value={angle} unit="°" min={0} max={89} onChange={setAngle} /></Field>}
        <Field label="Load"><Num value={load} unit="kg" onChange={setLoad} /></Field>
        <div className="card" style={{ marginTop: 10 }}>
          <h5>Notes</h5>
          <p className="hint" style={{ margin: 0 }}>{mf.note}. Wrap round a truss chord at a node, never mid-bay on a brace. Protect round slings from sharp edges. Spanset/steel wrap: use the basket-with-wrap factor and a shackle at the bite.</p>
        </div>
      </div>
      <div className="card result">
        <h5>Result</h5>
        <div className="kv">
          <span>Mode factor</span><span className="big">{mf.factor.toFixed(2)}</span>
          <span>Assembly WLL</span><span className="big">{assembly.toFixed(0)} kg</span>
          <span>Load</span><span>{load} kg</span>
          <span>Utilisation</span><span className={load > assembly ? 'bad' : load > assembly * 0.85 ? 'warn' : 'ok'}>{assembly ? `${Math.round((load / assembly) * 100)}%` : part && !published ? 'No published factor' : 'Not permitted'}</span>
          {legs > 1 && <><span>Tension per leg ({legs} legs)</span><span>{legT.toFixed(1)} kg</span></>}
          {legs > 1 && <><span>Tension multiplier</span><span>× {legTensionFactor(legs, angle).toFixed(3)}</span></>}
        </div>
        <table className="grid-table" style={{ marginTop: 10 }}>
          <thead><tr><th>Angle β</th><th className="num">Leg tension per 1000 kg (2-leg)</th></tr></thead>
          <tbody>{[0, 15, 30, 45, 60].map((b) => <tr key={b}><td>{b}°</td><td className="num">{(1000 * legTensionFactor(2, b)).toFixed(0)} kg</td></tr>)}</tbody>
        </table>
      </div>
    </div>
  )
}

function SpanCalc() {
  const [typeId, setTypeId] = useState(TRUSS_TYPES[0].id)
  const [span, setSpan] = useState(10)
  const [lc, setLc] = useState<SpanLoadCase>('UDL')
  const [support, setSupport] = useState<SpanSupport>('simple')
  const [cant, setCant] = useState(1)
  const [defl, setDefl] = useState(200)
  const [applied, setApplied] = useState(300)
  const t = findTruss(typeId)
  const EI = aluminiumEI(t.chordD, t.chordT, t.chordSpacing, t.shape === 'box' ? 4 : t.shape === 'tri' ? 3 : 2, t.E)
  const res = allowableForSpan(span, lc, t.allowMoment, t.allowShear, EI, t.weightPerM, defl, support, cant)
  type Allow = ReturnType<typeof allowableForSpan>
  const table = [2, 4, 6, 8, 10, 12, 14, 16, 18, 20].map((L) => ({ L, ...(Object.fromEntries((['UDL', 'CPL', 'TPL', 'QPL'] as SpanLoadCase[]).map((c) => [c, allowableForSpan(L, c, t.allowMoment, t.allowShear, EI, t.weightPerM, defl, support, cant)])) as Record<'UDL' | 'CPL' | 'TPL' | 'QPL', Allow>) }))
  const check = useMemo(() => {
    const total = support === 'continuous2' ? 2 * span : span + (support === 'cantilever' ? cant : 0)
    const sup = support === 'continuous2' ? [{ s: 0, id: 'A' }, { s: span, id: 'B' }, { s: 2 * span, id: 'C' }] : [{ s: 0, id: 'A' }, { s: span, id: 'B' }]
    const fr = { UDL: [], CPL: [0.5], TPL: [1 / 3, 2 / 3], QPL: [0.25, 0.5, 0.75], FPL: [0.2, 0.4, 0.6, 0.8] }[lc]
    const loads = fr.map((f, i) => ({ s: f * span, kg: applied / fr.length, id: `P${i}` }))
    return solveBeam({ length: total, EI, udlKgPerM: t.weightPerM + (lc === 'UDL' ? applied / span : 0), supports: sup, loads })
  }, [support, span, cant, lc, applied, EI, t.weightPerM])
  return (
    <div className="cols2">
      <div>
        <Field label="Truss"><select value={typeId} onChange={(e) => setTypeId(e.target.value)}>{TRUSS_TYPES.filter((x) => !x.layoutOnly).map((x) => <option key={x.id} value={x.id}>{x.maker} {x.model}</option>)}</select></Field>
        <Field label="Supports"><select value={support} onChange={(e) => setSupport(e.target.value as SpanSupport)}>{Object.entries(SPAN_SUPPORTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="Span"><MM value={span} onChange={setSpan} /></Field>
        {support === 'cantilever' && <Field label="Cantilever"><MM value={cant} onChange={setCant} /></Field>}
        <Field label="Load case"><select value={lc} onChange={(e) => setLc(e.target.value as SpanLoadCase)}>{Object.entries(SPAN_CASES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="Deflection limit"><Num value={defl} unit="L/" onChange={setDefl} /></Field>
        <div className="card result" style={{ marginTop: 8 }}>
          <div className="kv">
            <span>Allowable {lc === 'UDL' ? 'UDL' : 'per point'}</span><span className="big">{lc === 'UDL' ? `${res.perPointKg.toFixed(1)} kg/m` : `${res.perPointKg.toFixed(0)} kg`}</span>
            <span>Allowable total</span><span>{res.totalKg.toFixed(0)} kg</span>
            <span>Governed by</span><span>{res.governing}</span>
            <span>Deflection limit</span><span>{(res.defl * 1000).toFixed(1)} mm</span>
          </div>
        </div>
        <div className="card result" style={{ marginTop: 8 }}>
          <h5>Check an applied load</h5>
          <Field label="Total applied"><Num value={applied} unit="kg" onChange={setApplied} /></Field>
          {check.ok && (
            <div className="kv">
              <span>Max moment</span><span className={check.maxMomentKNm > t.allowMoment ? 'bad' : ''}>{check.maxMomentKNm.toFixed(2)} / {t.allowMoment} kNm</span>
              <span>Max shear</span><span className={check.maxShearKN > t.allowShear ? 'bad' : ''}>{check.maxShearKN.toFixed(2)} / {t.allowShear} kN</span>
              <span>Deflection</span><span className={check.maxDeflection > res.defl ? 'warn' : ''}>{(check.maxDeflection * 1000).toFixed(1)} mm</span>
              {check.reactions.map((r) => <span key={r.id} style={{ display: 'contents' }}><span>Reaction {r.id}</span><span className={r.kg < 0 ? 'bad' : ''}>{r.kg.toFixed(1)} kg</span></span>)}
            </div>
          )}
        </div>
      </div>
      <div>
        <table className="grid-table">
          <thead><tr><th>Span</th><th className="num">UDL kg/m</th><th className="num">CPL kg</th><th className="num">TPL kg</th><th className="num">QPL kg</th></tr></thead>
          <tbody>
            {table.map((r) => (
              <tr key={r.L} className={Math.abs(r.L - span) < 0.01 ? 'on' : ''}>
                <td>{r.L} m</td>
                <td className="num">{(r.UDL as ReturnType<typeof allowableForSpan>).perPointKg.toFixed(1)}</td>
                <td className="num">{(r.CPL as ReturnType<typeof allowableForSpan>).perPointKg.toFixed(0)}</td>
                <td className="num">{(r.TPL as ReturnType<typeof allowableForSpan>).perPointKg.toFixed(0)}</td>
                <td className="num">{(r.QPL as ReturnType<typeof allowableForSpan>).perPointKg.toFixed(0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="hint" style={{ marginTop: 6 }}>Calculated from indicative section values, self weight included. Use the manufacturer's certified load table for sign-off.</p>
      </div>
    </div>
  )
}

function SteelCalc() {
  const [len, setLen] = useState(7.937)
  const [hw, setHw] = useState(0.1)
  const [stockTxt, setStockTxt] = useState('20, 10, 5, 3, 2.5, 2, 1, 0.5')
  const stock = stockTxt.split(',').map((x) => Number(x.trim())).filter((x) => x > 0)
  const mu = steelMakeUp(len, stock, hw)
  return (
    <div className="cols2">
      <div>
        <Field label="Leg length (pin–pin)"><MM value={len} onChange={setLen} /></Field>
        <Field label="Hardware allowance"><MM value={hw} onChange={setHw} /></Field>
        <Field label="Steel stock (m)"><input type="text" value={stockTxt} onChange={(e) => setStockTxt(e.target.value)} /></Field>
      </div>
      <div className="card result">
        <h5>Make-up</h5>
        <table className="grid-table">
          <tbody>
            {mu.parts.map((p, i) => <tr key={i}><td>{p.label}</td><td className="num">{mmTxt(p.length)}</td></tr>)}
            <tr><td>Deck chain / adjustment</td><td className="num" style={{ fontWeight: 600 }}>{mmTxt(mu.deckChain)}</td></tr>
            <tr><td><b>Total</b></td><td className="num"><b>{mmTxt(mu.total + mu.deckChain)}</b></td></tr>
          </tbody>
        </table>
      </div>
    </div>
  )
}

// ======================= Layout assistant =======================
export function AssistantModal() {
  const set = useStore((s) => s.set)
  const project = useStore((s) => s.project)
  const localGdtf = useStore((s) => s.library.gdtfFiles)
  // GDTF fixtures first (full modes and geometry for console export), then the built-in generic types so a new user always gets lights
  const gdtfFixtures = mergeGdtfFiles(Object.values(project.fixtureTypes), localGdtf)
  const fixtures = [...gdtfFixtures, ...GENERIC_FIXTURES.filter((g) => !gdtfFixtures.some((f) => f.id === g.id))]
  const [step, setStep] = useState(0)
  const [c, setC] = useState({
    stageW: 12, stageD: 8, stageH: 1.2, trim: 7,
    trussType: 'prolyte-h30v', lines: 3, lineLen: 12, sideTrusses: false,
    hoistType: 'h500-d8p', maxSpacing: 0, ground: false, gsRoof: false, towerType: 'prolyte-s52v', canopy: true,
    fixtureType: gdtfFixtures[0]?.id ?? 'generic:spot', perBar: 6, washType: gdtfFixtures[0] ? '' : 'generic:washmh', washPerBar: 4, frontLight: true,
    pa: true, paType: 'la-k2', paCount: 10, paTrim: 9, subs: true, subType: 'la-ks28', subCount: 4,
    screen: false
  })
  const tt = findTruss(c.trussType)
  const EI = aluminiumEI(tt.chordD, tt.chordT, tt.chordSpacing, tt.shape === 'box' ? 4 : 3, tt.E)
  // suggest hoist spacing: largest span where per-bar load passes as UDL
  const mainFixture = fixtures.find((fixture) => fixture.id === c.fixtureType)
  const secondFixture = fixtures.find((fixture) => fixture.id === c.washType)
  const perBar = mainFixture ? c.perBar : 0
  const secondPerBar = secondFixture ? c.washPerBar : 0
  const cable = project.settings.cableKgPerFixture
  const barKgPerM = (perBar * ((mainFixture?.weightKg ?? 0) + cable)
    + secondPerBar * ((secondFixture?.weightKg ?? 0) + cable)) / Math.max(1, c.lineLen)
  const suggested = useMemo(() => {
    let best = 2
    for (let L = 2; L <= 16; L += 0.5) {
      const r = allowableForSpan(L, 'UDL', tt.allowMoment, tt.allowShear, EI, tt.weightPerM, 200)
      if (r.perPointKg >= barKgPerM * 1.1) best = L
    }
    return best
  }, [tt, EI, barKgPerM])
  const spacing = c.maxSpacing || suggested
  const steps = ['Stage', 'Truss', 'Hoists', 'Lighting', 'Audio', 'Build']
  const build = () => {
    const objs: SceneObj[] = []
    const state = useStore.getState()
    const mainType = mainFixture && perBar ? state.addFixtureType(mainFixture) : undefined
    const secondType = secondFixture && secondPerBar ? state.addFixtureType(secondFixture) : undefined
    const p = JSON.parse(JSON.stringify(useStore.getState().project))
    objs.push(makeBox('Stage', { x: 0, y: c.stageD / 2, z: c.stageH / 2 }, { x: c.stageW, y: c.stageD, z: c.stageH }, 'deck', '#2e3238'))
    if (c.screen) { const s = makeBox('LED screen', { x: 0, y: c.stageD - 0.4, z: c.stageH + 3 }, { x: Math.min(10, c.stageW - 2), y: 0.15, z: 4.5 }, 'screen'); s.media = { kind: 'none', brightness: 1 }; s.led = { panelId: 'generic-500', mount: 'flown' }; objs.push(s) }
    const ys = c.lines === 1 ? [c.stageD / 2] : Array.from({ length: c.lines }, (_, i) => (i === 0 ? -0.5 : (c.stageD - 0.5) * (i / (c.lines - 1))))
    let hn = 1, fid = 101
    const names = c.lines === 1 ? ['LX1'] : ys.map((_, i) => (i === 0 ? 'FOH truss' : `LX${i}`))
    if (c.gsRoof) {
      // ground support roof: towers to the floor at both ends of every line (and along long lines), a corner block on
      // each tower head, the lines as roof beams between blocks, and side beams tying the heads together
      const d = tt.depth, W = c.lineLen
      const nT = Math.max(2, Math.ceil(W / spacing) + 1)
      const xs = Array.from({ length: nT }, (_, i) => -W / 2 + (W * i) / (nT - 1))
      let tn = 1
      const heads: { x: number; y: number }[] = []
      ys.forEach((y, li) => {
        xs.forEach((x) => {
          const tower = makeTruss(c.towerType, { x, y, z: 0 }, c.trim - d / 2, `GS tower ${tn}`)
          tower.rot = { x: 0, y: -90, z: 0 }
          const plate = makeBox(`Base plate ${tn}`, { x, y, z: 0.01 }, { x: 0.8, y: 0.8, z: 0.02 }, 'set', '#6b7078')
          plate.weightKg = 0
          const cube = makeTruss(c.trussType, { x: x - d / 2, y, z: c.trim }, d, `Block ${tn}`)
          cube.piece = 'cube'
          objs.push(tower, plate, cube)
          heads.push({ x, y }); tn++
        })
        for (let i = 0; i < nT - 1; i++) {
          const t = makeTruss(c.trussType, { x: xs[i] + d / 2, y, z: c.trim }, xs[i + 1] - xs[i] - d, nT > 2 ? `${names[li]} ${i + 1}` : names[li])
          objs.push(t)
        }
      })
      // side beams along the outer towers (and every tower column when there are several lines)
      if (ys.length > 1) for (const x of xs) for (let i = 0; i < ys.length - 1; i++) {
        const t = makeTruss(c.trussType, { x, y: ys[i] + d / 2, z: c.trim }, ys[i + 1] - ys[i] - d, `Roof side ${x < 0 ? 'SR' : x > 0 ? 'SL' : 'C'} ${i + 1}`)
        t.rot = { x: 0, y: 0, z: 90 }
        objs.push(t)
      }
      if (c.canopy) {
        const y0 = Math.min(...ys), y1 = Math.max(...ys)
        const roof = makeBox('Roof canopy', { x: 0, y: (y0 + y1) / 2, z: c.trim + d / 2 + 0.6 }, { x: W + 1, y: y1 - y0 + 1, z: 0.04 }, 'set', '#1d2026')
        roof.weightKg = Math.round((W + 1) * (y1 - y0 + 1) * 0.6) // PVC roof skin, about 0.6 kg/m²
        roof.material = 'stage-black'
        roof.canopy = true
        objs.push(roof)
      }
    }
    ys.forEach((y, li) => {
      if (c.gsRoof) {
        // fixtures only: the beams were built above
        const place = (typeId: string, n: number, offset: number) => {
          for (let i = 0; i < n; i++) {
            const x = -c.lineLen / 2 + ((i + 0.5 + offset) * c.lineLen) / n
            const f = makeFixture(p, typeId, { x: Math.max(-c.lineLen / 2 + 0.6, Math.min(c.lineLen / 2 - 0.6, x)), y, z: c.trim - tt.depth / 2 }, { fid: fid++, position: names[li], unit: i + 1 })
            if (li === 0 && c.frontLight) f.tilt = 35
            objs.push(f); p.objects.push(f)
          }
        }
        if (mainFixture && perBar) place(mainType ?? mainFixture.id, perBar, 0)
        if (secondFixture && secondPerBar) place(secondType ?? secondFixture.id, secondPerBar, 0.25)
        return
      }
      const t = makeTruss(c.trussType, { x: -c.lineLen / 2, y, z: c.trim }, c.lineLen, names[li])
      objs.push(t)
      const nH = Math.max(2, Math.ceil(c.lineLen / spacing) + 1)
      const inset = Math.min(0.5, c.lineLen * 0.05)
      for (let i = 0; i < nH; i++) {
        const s = inset + ((c.lineLen - 2 * inset) * i) / (nH - 1)
        const h = c.ground ? makeHoist('tower-gs', { x: -c.lineLen / 2 + s, y, z: c.trim + tt.depth / 2 }, `T${hn++}`) : makeHoist(c.hoistType, { x: -c.lineLen / 2 + s, y, z: c.trim + tt.depth / 2 }, `H${hn++}`, c.trim + 4)
        objs.push(h)
      }
      const place = (typeId: string, n: number, offset: number) => {
        for (let i = 0; i < n; i++) {
          const x = -c.lineLen / 2 + ((i + 0.5 + offset) * c.lineLen) / (n + offset * 2 > 0 ? n : 1)
          const f = makeFixture(p, typeId, { x: Math.max(-c.lineLen / 2 + 0.2, Math.min(c.lineLen / 2 - 0.2, x)), y, z: c.trim - tt.depth / 2 }, { fid: fid++, position: names[li], unit: i + 1 })
          if (li === 0 && c.frontLight) f.tilt = 35
          objs.push(f)
          p.objects.push(f)
        }
      }
      if (mainFixture && perBar) place(mainType ?? mainFixture.id, perBar, 0)
      if (secondFixture && secondPerBar) place(secondType ?? secondFixture.id, secondPerBar, 0.25)
    })
    if (c.pa) {
      const sp = findSpeaker(c.paType)
      const bump = sp.bumperId ? findSpeaker(sp.bumperId) : undefined
      for (const side of [-1, 1]) {
        const a = makeArray(c.paType, { x: side * (c.stageW / 2 + 1.5), y: -0.5, z: c.paTrim }, Math.min(c.paCount, sp.maxFlownElements ?? c.paCount), bump?.weightKg ?? 60, side < 0 ? 'PA L' : 'PA R')
        a.role = 'main'
        const as = autoSplay(a, [], 4, 40, 1.6)
        a.siteAngle = as.siteAngle
        a.splays = as.splays
        a.pickOffset = balancedPickOffset(a)
        objs.push(a)
        for (const [i, pick] of arrayPickPoints(a).entries()) {
          const suffix = a.pickMode === 'single' ? '' : i === 0 ? 'F' : 'R'
          objs.push(makeHoist('h1000-d8p', pick, `PA${side < 0 ? 'L' : 'R'}${suffix}`, c.paTrim + 4))
        }
      }
      if (c.subs) {
        for (let i = 0; i < c.subCount; i++) {
          const s = makeArray(c.subType, { x: -c.stageW / 2 + ((i + 0.5) * c.stageW) / c.subCount, y: -1.2, z: 0 }, 1, 0, `SUB ${i + 1}`)
          s.stack = true
          s.splays = []
          s.role = 'sub'
          objs.push(s)
        }
      }
    }
    // every motor gets a default rig stack (round sling basket on steel, 1 m choke on truss)
    for (const o of objs) if (o.kind === 'hoist' && o.suspension !== 'ground' && o.typeId !== 'tower-gs') o.rig = defaultRig(o)
    useStore.getState().addObjects(objs)
    set({ showAssistant: false, step: 'structural', status: `Layout built: ${objs.length} objects. Check the structural results.` })
    const wall = objs.find((o) => o.kind === 'box' && o.role === 'screen')
    if (wall?.kind === 'box') offerLedSupport(wall)
  }
  return (
    <Modal
      title="Layout Assistant"
      onClose={() => set({ showAssistant: false })}
      footer={
        <>
          <span className="hint" style={{ margin: 0 }}>Step {step + 1} of {steps.length}: {steps[step]}</span>
          <div className="row" style={{ flex: 'none' }}>
            <button className="btn" disabled={step === 0} onClick={() => setStep(step - 1)}>Back</button>
            {step < steps.length - 1 ? <button className="btn primary" onClick={() => setStep(step + 1)}>Next</button> : <button className="btn primary" onClick={build}>Build layout</button>}
          </div>
        </>
      }
    >
      <div className="wiz-steps">{steps.map((s, i) => <div key={s} className={i <= step ? 'on' : ''} />)}</div>
      {step === 0 && (
        <>
          <p className="hint">Start with the stage. All sizes are in millimetres. You can type maths like 12000-600.</p>
          <Field label="Stage width"><MM value={c.stageW} onChange={(stageW) => setC({ ...c, stageW, lineLen: Math.max(c.lineLen, stageW) })} /></Field>
          <Field label="Stage depth"><MM value={c.stageD} onChange={(stageD) => setC({ ...c, stageD })} /></Field>
          <Field label="Stage height"><MM value={c.stageH} onChange={(stageH) => setC({ ...c, stageH })} /></Field>
          <label className="chk"><input type="checkbox" checked={c.screen} onChange={(e) => setC({ ...c, screen: e.target.checked })} /> Add an upstage LED screen</label>
        </>
      )}
      {step === 1 && (
        <>
          <p className="hint">How many straight truss lines across the stage? The first is placed just downstage (front light), the rest spread upstage.</p>
          <Field label="Truss type"><select value={c.trussType} onChange={(e) => setC({ ...c, trussType: e.target.value })}>{TRUSS_TYPES.filter((t) => !t.layoutOnly).map((t) => <option key={t.id} value={t.id}>{t.maker} {t.model}</option>)}</select></Field>
          <Field label="Number of lines"><Num value={c.lines} min={1} max={8} onChange={(lines) => setC({ ...c, lines })} /></Field>
          <Field label="Line length"><MM value={c.lineLen} onChange={(lineLen) => setC({ ...c, lineLen })} /></Field>
          <Field label="Trim height"><MM value={c.trim} onChange={(trim) => setC({ ...c, trim })} /></Field>
        </>
      )}
      {step === 2 && (
        <>
          <p className="hint">Each line gets hoists spaced so the truss passes the span check with the fixtures from the next step. Suggested spacing for {tt.model}: <b>{mmTxt(suggested)}</b>.</p>
          <Field label="Supported by"><select value={c.gsRoof ? 'roof' : c.ground ? 'towers' : 'hoists'} onChange={(e) => setC({ ...c, gsRoof: e.target.value === 'roof', ground: e.target.value === 'towers' })}>
            <option value="hoists">Chain hoists from the venue roof</option>
            <option value="roof">Ground support roof (towers, roof beams and canopy)</option>
            <option value="towers">Ground support tower markers only</option>
          </select></Field>
          {c.gsRoof && <>
            <Field label="Tower truss"><select value={c.towerType} onChange={(e) => setC({ ...c, towerType: e.target.value })}>{TRUSS_TYPES.filter((t) => !t.layoutOnly && t.shape === 'box').map((t) => <option key={t.id} value={t.id}>{t.maker} {t.model}</option>)}</select></Field>
            <label className="chk"><input type="checkbox" checked={c.canopy} onChange={(e) => setC({ ...c, canopy: e.target.checked })} /> Roof canopy over the grid</label>
            <p className="hint">Builds {c.lines * Math.max(2, Math.ceil(c.lineLen / spacing) + 1)} towers ({c.lines} line{c.lines === 1 ? '' : 's'} × {Math.max(2, Math.ceil(c.lineLen / spacing) + 1)}) on 800 mm base plates, a corner block on each tower head, the lines as roof beams between them and side beams tying the heads together. Each tower's Inspector shows whether it needs ballast, an outrigger or a tie-back. Outdoors, set the wind in Outdoor event: a canopy catches the wind, so check the supplier's wind limits and ballast tables.</p>
          </>}
          {!c.ground && !c.gsRoof && <Field label="Hoist"><select value={c.hoistType} onChange={(e) => setC({ ...c, hoistType: e.target.value })}>{HOIST_TYPES.filter((h) => h.id !== 'tower-gs').map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}</select></Field>}
          <Field label={c.gsRoof ? 'Max tower spacing' : 'Max spacing'}><MM value={spacing} onChange={(maxSpacing) => setC({ ...c, maxSpacing })} /></Field>
          <div className="kv"><span>{c.gsRoof ? 'Towers per line' : 'Hoists per line'}</span><span>{Math.max(2, Math.ceil(c.lineLen / spacing) + 1)}</span></div>
        </>
      )}
      {step === 3 && (
        <>
          <Field label="Main fixture"><select value={c.fixtureType} onChange={(e) => setC({ ...c, fixtureType: e.target.value })}><option value="">None</option>{gdtfFixtures.length > 0 && <optgroup label="GDTF files">{gdtfFixtures.map((f) => <option key={f.id} value={f.id}>{f.manufacturer} {f.shortName || f.name}</option>)}</optgroup>}<optgroup label="Generic">{fixtures.filter((f) => f.source === 'generic').map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</optgroup></select></Field>
          <Field label="Per line"><Num value={c.perBar} min={0} max={40} onChange={(perBar) => setC({ ...c, perBar })} /></Field>
          <Field label="Second fixture"><select value={c.washType} onChange={(e) => setC({ ...c, washType: e.target.value })}><option value="">None</option>{gdtfFixtures.length > 0 && <optgroup label="GDTF files">{gdtfFixtures.map((f) => <option key={f.id} value={f.id}>{f.manufacturer} {f.shortName || f.name}</option>)}</optgroup>}<optgroup label="Generic">{fixtures.filter((f) => f.source === 'generic').map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</optgroup></select></Field>
          <Field label="Per line"><Num value={c.washPerBar} min={0} max={40} onChange={(washPerBar) => setC({ ...c, washPerBar })} /></Field>
          <label className="chk"><input type="checkbox" checked={c.frontLight} onChange={(e) => setC({ ...c, frontLight: e.target.checked })} /> Aim fixtures on the front truss down for front light</label>
          <p className="hint">Generic fixtures work straight away. Import or download GDTF files in Lighting to use exact models here; they export to consoles with full modes. Set a fixture to None to skip lighting.</p>
        </>
      )}
      {step === 4 && (
        <>
          <label className="chk"><input type="checkbox" checked={c.pa} onChange={(e) => setC({ ...c, pa: e.target.checked })} /> Left/right flown PA (angles worked out automatically)</label>
          {c.pa && (
            <>
              <Field label="Element"><select value={c.paType} onChange={(e) => setC({ ...c, paType: e.target.value })}>{SPEAKER_TYPES.filter((s) => s.kind === 'line-array').map((s) => <option key={s.id} value={s.id}>{s.maker} {s.model}</option>)}</select></Field>
              <Field label="Per side"><Num value={c.paCount} min={1} max={24} onChange={(paCount) => setC({ ...c, paCount })} /></Field>
              <Field label="Pick height"><MM value={c.paTrim} onChange={(paTrim) => setC({ ...c, paTrim })} /></Field>
              <label className="chk"><input type="checkbox" checked={c.subs} onChange={(e) => setC({ ...c, subs: e.target.checked })} /> Ground subs along the stage front</label>
              {c.subs && (
                <>
                  <Field label="Sub"><select value={c.subType} onChange={(e) => setC({ ...c, subType: e.target.value })}>{SPEAKER_TYPES.filter((s) => s.kind === 'sub').map((s) => <option key={s.id} value={s.id}>{s.maker} {s.model}</option>)}</select></Field>
                  <Field label="Quantity"><Num value={c.subCount} min={1} max={24} onChange={(subCount) => setC({ ...c, subCount })} /></Field>
                </>
              )}
            </>
          )}
        </>
      )}
      {step === 5 && (
        <>
          <p className="hint">Ready to build. This adds to the current project. You can undo with Cmd/Ctrl+Z.</p>
          <div className="kv">
            <span>Stage</span><span>{mmTxt(c.stageW)} × {mmTxt(c.stageD)} × {mmTxt(c.stageH)}</span>
            <span>Truss</span><span>{c.lines} × {mmTxt(c.lineLen)} {tt.model} @ {mmTxt(c.trim)}</span>
            <span>Supports</span><span>{c.lines * Math.max(2, Math.ceil(c.lineLen / spacing) + 1)} {c.ground ? 'towers' : 'hoists'} @ ≤ {mmTxt(spacing)}</span>
            <span>Fixtures</span><span>{c.lines * (perBar + secondPerBar)}</span>
            <span>PA</span><span>{c.pa ? `2 × ${c.paCount} ${findSpeaker(c.paType).model}${c.subs ? ` + ${c.subCount} subs` : ''}` : 'none'}</span>
          </div>
        </>
      )}
    </Modal>
  )
}

// ======================= Settings =======================
export function SettingsModal() {
  const s = useStore()
  const m: MachineProfile | undefined = s.machine
  const [ver, setVer] = useState('')
  const [upd, setUpd] = useState('')
  const [tab, setTab] = useState<'general' | 'interface'>('general')
  useEffect(() => {
    window.api.appVersion().then(setVer)
  }, [])
  return (
    <Modal title="Settings" wide={tab === 'interface'} onClose={() => s.set({ showSettings: false })}>
      <div className="seg" style={{ marginBottom: 10 }}>
        <button className={tab === 'general' ? 'on' : ''} onClick={() => setTab('general')}>General</button>
        <button className={tab === 'interface' ? 'on' : ''} onClick={() => setTab('interface')}>Interface & shortcuts</button>
      </div>
      {tab === 'interface' ? <InterfaceSettings /> : <div className="cols2">
        <div>
          <div className="section">
            <h4>Performance (auto-optimise)</h4>
            <label className="chk"><input type="checkbox" checked={s.tierAuto} onChange={(e) => s.set({ tierAuto: e.target.checked, tier: e.target.checked && m ? m.tier : s.tier })} /> Optimise automatically for this computer</label>
            <Field label="Quality">
              <select value={s.tier} disabled={s.tierAuto} onChange={(e) => s.set({ tier: e.target.value as typeof s.tier })}>
                <option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="ultra">Ultra</option>
              </select>
            </Field>
            <div className="kv">
              <span>Resolution scale</span><span>{TIERS[s.tier].dpr.join('–')}×</span>
              <span>Real light sources</span><span>{TIERS[s.tier].maxSpotLights}</span>
              <span>Shadows</span><span>{TIERS[s.tier].shadows ? 'on' : 'off'}</span>
              <span>Truss detail</span><span>{TIERS[s.tier].trussDetail}</span>
            </div>
          </div>
          <div className="section">
            <h4>Autosave</h4>
            <label className="chk"><input type="checkbox" checked={s.autosave.enabled} onChange={(e) => s.set({ autosave: { ...s.autosave, enabled: e.target.checked } })} /> Autosave backups</label>
            <Field label="Every"><Num value={s.autosave.minutes} unit="min" min={0.5} max={60} step={0.5} onChange={(minutes) => s.set({ autosave: { ...s.autosave, minutes } })} /></Field>
            <label className="chk"><input type="checkbox" checked={s.autosave.toFile} onChange={(e) => s.set({ autosave: { ...s.autosave, toFile: e.target.checked } })} /> Also save to the project file</label>
            <p className="hint">The last 10 backups are kept. After a crash you'll be offered the latest one.</p>
            <div className="btns"><button className="btn small" onClick={() => window.api.autosaveOpenFolder()}>Open autosave folder</button></div>
          </div>
          <div className="section">
            <h4>Grid</h4>
            <Field label="Snap"><MM value={s.snap} onChange={(snap) => s.set({ snap })} /></Field>
          </div>
        </div>
        <div>
          <div className="section">
            <h4>This computer</h4>
            {m ? (
              <div className="kv">
                <span>CPU</span><span title={m.cpuModel}>{m.cpuModel.slice(0, 28)}</span>
                <span>Threads</span><span>{m.cpuCores}</span>
                <span>Memory</span><span>{m.totalMemGB.toFixed(0)} GB</span>
                <span>GPU</span><span title={m.gpuRenderer}>{m.gpuRenderer.replace(/ANGLE \(|\)$/g, '').slice(0, 28)}</span>
                <span>Max texture</span><span>{m.maxTexture}</span>
                <span>Score</span><span>{m.score.toFixed(0)}</span>
                <span>Recommended</span><span>{m.tier}</span>
              </div>
            ) : <p className="hint">Profiling…</p>}
          </div>
          <div className="section">
            <h4>Diagnostics</h4>
            <button className="btn small" onClick={async () => { const error = await window.api.openDiagnostics(); if (error) useStore.getState().setStatus(error) }}>Open local crash logs</button>
            <h4>Updates</h4>
            <div className="kv"><span>Version</span><span>{ver}</span></div>
            <div className="btns"><button className="btn" onClick={async () => { setUpd('Checking…'); const r = await window.api.updateCheck(); setUpd(r.state === 'dev' ? 'Updates are checked in installed builds only.' : r.state === 'unconfigured' ? 'This build has no update feed. Download the latest installer from GitHub Releases.' : r.state === 'error' ? `Error: ${r.message}` : r.state === 'manual' ? `Version ${r.version} is available. Download the Mac installer from GitHub Releases and replace OpenRig Studio in Applications.` : r.state === 'ready' ? `Version ${r.version} is ready. Choose Restart to update in the status bar.` : r.state === 'available' ? `Version ${r.version} is available. See the status bar for download progress.` : r.state === 'current' ? `No update offered. Release feed version: ${r.version}.` : 'This installation cannot check for updates. Download the latest installer from GitHub Releases.') }}>Check for updates</button>
              <a className="btn" href="https://github.com/catalyst-91/OpenRig-Studio/releases/latest" target="_blank" rel="noreferrer">GitHub Releases</a></div>
            {upd && <p className="hint">{upd}</p>}
          </div>
        </div>
      </div>}
    </Modal>
  )
}

// ======================= Import PDF / DXF underlay =======================
export function UnderlayImportModal() {
  const vivien = useStore((s) => s.importVivien)
  const set = useStore((s) => s.set)
  const commit = useStore((s) => s.commit)
  const [showLidar, setShowLidar] = useState(false)
  const [native, setNative] = useState<{ name: string; path: string; kind: NativeDrawingKind; companions: string[] }>()
  const [nativeNotice, setNativeNotice] = useState('')
  const [file, setFile] = useState<{ name: string; kind: 'pdf' | 'dxf' | 'image' } | null>(null)
  const [sheetImage, setSheetImage] = useState('')
  const [pdfs, setPdfs] = useState<{ name: string; data: PdfInfo; path?: string; hash?: string }[]>([])
  const [dxf, setDxf] = useState<DxfInfo | null>(null)
  const [source, setSource] = useState<{ path: string; name: string; hash: string; rodeo?: boolean; elevation: boolean }>()
  const [pages, setPages] = useState<Set<string>>(new Set())
  const [layers, setLayers] = useState<Set<string>>(new Set())
  const [scale, setScale] = useState(100)
  const [unitScale, setUnitScale] = useState(0.001)
  const [centreDxf, setCentreDxf] = useState(true)
  const [venueDxf, setVenueDxf] = useState(false)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState('')
  const [err, setErr] = useState('')
  const loadDrawing = async (input: { name: string; path: string; data: Uint8Array }, fromNative?: NativeDrawingKind) => {
    const ext = input.name.split('.').at(-1)?.toLowerCase()
    setSource({ path: input.path, name: input.name, hash: await fingerprint(input.data), rodeo: /\.vwx$/i.test(input.path) || undefined, elevation: vivien === true || fromNative === 'vvn' })
    if (ext === 'vwx' || ext === 'vvn') {
      const kind = identifyNativeDrawing(input.name, input.data)
      if (!kind) throw new Error('This file does not match the known ' + ext.toUpperCase() + ' drawing header.')
      const companions = await window.api.findDrawingCompanions(input.path)
      setNative({ name: input.name, path: input.path, kind, companions })
      setFile(null)
      return
    }
    if (ext === 'pdf') {
      setPdfs([{ name: input.name, path: input.path, hash: await fingerprint(input.data), data: await openPdf(input.data, { firstThumbnailOnly: evidenceKind(input.name) === 'load-report' }) }])
      setPages(new Set(['0:1']))
      setFile({ name: input.name, kind: 'pdf' })
      return
    }
    if (ext === 'jpg' || ext === 'jpeg' || ext === 'png') {
      const mime = ext === 'png' ? 'image/png' : 'image/jpeg'
      const url = await new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.readAsDataURL(new Blob([input.data as BlobPart], { type: mime })) })
      setSheetImage(url)
      setFile({ name: input.name, kind: 'image' })
      return
    }
    if (ext === 'mvr') {
      const original = useStore.getState().project
      const result = await importMVR(input.data, original)
      if (!result.objects.length) throw new Error('No supported objects or fixtures with GDTF profiles were found in this MVR.')
      await saveRestorePoint(original, 'Before native drawing companion import')
      if (useStore.getState().project !== original) throw new Error('The drawing changed during import.')
      commit((p) => {
        const ids = new Map(result.types.map((type) => {
          const stored = fixtureForProject(p.fixtureTypes, type)
          p.fixtureTypes[stored.id] = stored
          return [type.id, stored.id]
        }))
        for (const object of result.objects) {
          if (object.kind === 'fixture') object.typeId = ids.get(object.typeId) ?? object.typeId
          if (!p.layers.some((layer) => layer.name === object.layer)) p.layers.push({ name: object.layer, color: '#8896a7', visible: true })
          p.objects.push(object)
        }
      })
      set({ showUnderlay: false, importVivien: false, status: 'Imported ' + result.objects.length + ' objects from ' + input.name })
      return
    }
    if (ext !== 'dxf') throw new Error('Choose an ASCII DXF, PDF, MVR export or a JPG/PNG sheet.')
    const info = parseDxf(new TextDecoder().decode(input.data), vivien === true || fromNative === 'vvn')
    if (!info.layers.length) throw new Error('No supported linework or rig points were found in this ASCII DXF.')
    setDxf(info); setCentreDxf(true); setUnitScale(info.unitScale); setLayers(new Set(info.layers.map((l) => l.name)))
    setVenueDxf(!(vivien === true || fromNative === 'vvn') && looksLikeVenuePlan(info, info.layers.map((l) => l.name)))
    setFile({ name: input.name, kind: 'dxf' })
  }
  const read = async (action: () => Promise<void>) => {
    setErr(''); setNativeNotice(''); setBusy(true)
    try { await action() } catch (error) { setErr((error as Error).message) }
    finally { setBusy(false) }
  }
  const pick = () => read(async () => {
    const [input] = await window.api.openFiles(vivien ? [{ name: 'Vivien project or DXF', extensions: ['vvn', 'dxf'] }]
      : [{ name: 'Drawings', extensions: ['pdf', 'dxf', 'vwx', 'vvn', 'jpg', 'jpeg', 'png'] }])
    if (!input) return
    setNative(undefined)
    setFile(null)
    await loadDrawing(input)
  })
  const pickPdfSet = async () => {
    setErr('')
    setNative(undefined)
    setBusy(true)
    try {
      const files = await window.api.openFiles([{ name: 'Venue PDFs', extensions: ['pdf'] }], true)
      if (!files.length) return
      setFile(null)
      const setData = []
      for (const input of files) setData.push({ name: input.name, path: input.path, hash: await fingerprint(input.data), data: await openPdf(input.data, { firstThumbnailOnly: evidenceKind(input.name) === 'load-report' }) })
      setPdfs(setData)
      setPages(new Set(setData.flatMap((entry, i) => evidenceKind(entry.name) === 'load-report' ? [i + ':1'] : entry.data.pages.map((page) => i + ':' + page.index))))
      setFile({ name: files.length === 1 ? files[0].name : files.length + ' PDF drawings', kind: 'pdf' })
    } catch (error) { setErr(String(error)) }
    finally { setBusy(false) }
  }
  const doImport = async () => {
    setBusy(true)
    try {
      const original = useStore.getState().project
      const out: Underlay[] = []
      if (file?.kind === 'pdf') for (const [i, document] of pdfs.entries()) {
        for (const page of document.data.pages) if (pages.has(i + ':' + page.index)) {
          setProgress('Reading sheet ' + (out.length + 1) + ' of ' + pages.size + ' · ' + document.name)
          const sheet = await pdfPageUnderlay(document.data, page.index, scale, document.name)
          if (document.path && document.hash) sheet.link = { path: document.path, name: document.name, hash: document.hash, readAt: new Date().toISOString(), page: page.index }
          out.push(sheet)
        }
      }
      if (file?.kind === 'image' && sheetImage) {
        setProgress('Reading the sheet text (title block, scale, schedules)…')
        out.push(await imageSheetUnderlay(sheetImage, file.name, scale))
      }
      if (file?.kind === 'dxf' && dxf) {
        const u = dxfUnderlay(dxf, file.name, [...layers], unitScale, centreDxf)
        const centre = centreDxf ? { x: (dxf.bounds.minX + dxf.bounds.maxX) / 2, y: dxf.bounds.minY } : { x: 0, y: 0 }
        if (venueDxf) setProgress('Reading walls, doors, seats, legend and notes…')
        const drawing = venueDxf ? dxfVenueDrawing(u, dxf, [...layers], unitScale, centre) : u
        if (source) {
          // a venue plan is centred again on its picked layers
          const origin = { x: centre.x + drawing.offset.x / unitScale, y: centre.y + drawing.offset.y / unitScale }, ids = new Set(u.rigPoints?.map((q) => q.id))
          drawing.link = { path: source.path, name: source.name, hash: source.hash, readAt: new Date().toISOString(), rodeo: source.rodeo,
            dxf: dxfLink(dxf, drawing.rigPoints?.filter((q) => ids.has(q.id)) ?? [], [...layers], origin, unitScale, source.elevation) }
        }
        out.push(drawing)
      }
      const count = out.reduce((sum, u) => sum + (u.rigPoints?.length ?? 0), 0)
      if (!out.length) return
      if (file?.kind === 'pdf') {
        // sheets of one PDF set with the same page size share the most reliable scale: a scale already
        // confirmed in the project, or the best high-confidence reading in this import
        let shared = 0
        for (const sheet of out) {
          if (!sheet.venueDrawing?.scale || sheet.venueDrawing.scale.confidence === 'high') continue
          const pool = [...original.underlays, ...out]
          const source = siblingSheets(pool, sheet).find((o) => o.venueDrawing?.scaleConfirmed && o.venueDrawing.scale) ??
            siblingSheets(out, sheet).find((o) => o.venueDrawing?.scale?.confidence === 'high' && o.venueDrawing.scale.applied === 'detected')
          if (source && shareSheetScale(source, sheet) === 'applied') {
            if (!source.venueDrawing?.scaleConfirmed) sheet.venueDrawing!.scaleConfirmed = false
            shared++
          }
        }
        if (shared) setProgress(`Used the scale from a matching sheet on ${shared} sheet${shared === 1 ? '' : 's'}.`)
      }
      if (file?.kind === 'pdf' && out.length > 1) {
        const firstPlan = out.find((sheet) => sheet.visible)
        out.forEach((sheet) => { sheet.visible = sheet === firstPlan })
      }
      if (native) for (const underlay of out) underlay.sourceDrawing = { name: native.name, format: native.kind }
      await saveRestorePoint(original, vivien ? 'Before CAST Vivien import' : 'Before drawing import')
      if (useStore.getState().project !== original) throw new Error('The drawing changed during import. Choose Import again.')
      commit((p) => { p.underlays.push(...out) })
      const pdfSheet = out.find((u) => u.venueDrawing)
      set({ showUnderlay: false, importVivien: false, showHousePoints: !pdfSheet && count > 0,
        ...(pdfSheet ? { showTools: 'venue-drawing', venueDrawingId: pdfSheet.id } : {}),
        status: `Imported ${out.length} drawing sheets · ${pdfSheet ? out.reduce((n, u) => n + (u.venueDrawing?.marks.length ?? 0), 0) + ' drawing candidates' : count + ' candidate rigging points'}` })
    } catch (error) {
      setErr(String(error))
    } finally {
      setBusy(false)
      setProgress('')
    }
  }
  const close = () => set({ showUnderlay: false, importVivien: false })
  return (
    <Modal
      title={vivien ? "Import CAST Vivien drawing" : "Import drawing as underlay"}
      wide
      onClose={close}
      footer={<><span className="hint" style={{ margin: 0 }}>{file?.name ?? 'PDF pages or DXF layers'}</span><div className="row" style={{ flex: 'none' }}><button className="btn" onClick={close}>Cancel</button><button className="btn primary" disabled={!file || busy || (file.kind === 'dxf' ? !layers.size : file.kind === 'pdf' ? !pages.size : !sheetImage)} onClick={doImport}>{busy ? 'Working…' : 'Import'}</button></div></>}
    >
      {vivien && <p className="hint">Export the desired scene or layers from Vivien as ASCII DXF. Supported linework and face edges appear as a layered reference with their original elevations. Use it to trace and position OpenRig objects.</p>}
      <div className="btns"><button className="btn primary" onClick={pick} disabled={busy}>{vivien ? 'Choose VVN or DXF…' : 'Choose drawing…'}</button>
        {!vivien && <><button className="btn" disabled={busy} onClick={pickPdfSet}>Choose PDF set…</button>
          <button className="btn" disabled={busy} aria-expanded={showLidar} onClick={() => setShowLidar(!showLidar)}>LiDAR scan…</button></>}</div>
      {showLidar && <LidarImport close={close} />}
      {progress && <p role="status">{progress}</p>}
      {err && <p className="warn">{err}</p>}
      {native && <section className="section">
        <h4>{nativeDrawingSources[native.kind].name} · {native.name}</h4>
        <p className="hint">OpenRig has recognised the native file. Import a PDF for venue symbols, an ASCII DXF for drawing layers, or a supported MVR for fixtures. Use a companion export from the same design.</p>
        {native.kind === 'vwx' && <>
          <p className="hint">Rodeo can convert supported Vectorworks files locally into DXF layers. Check the preview, scale and alignment before importing.</p>
          <div className="btns">
            <button className="btn" disabled={busy} onClick={() => void read(async () => {
              if (await window.api.chooseRodeo()) setNativeNotice('Rodeo linked. You can now convert this drawing.')
            })}>Choose installed Rodeo…</button>
            <button className="btn" disabled={busy} onClick={() => void read(async () => {
              setProgress('Converting locally with Rodeo…')
              try { await loadDrawing(await window.api.convertRodeoDrawing(native.path), native.kind); setCentreDxf(false) }
              finally { setProgress('') }
            })}>Convert with Rodeo</button>
            <a className="btn" href="https://github.com/rodeobuild/rodeo/blob/main/cli/README.md" target="_blank" rel="noreferrer">Rodeo setup</a>
          </div>
        </>}
        <div className="btns">
          <button className="btn" disabled={busy} onClick={() => void read(async () => {
            await window.api.openDrawingSource(native.path)
            setNativeNotice('Requested the associated app. Export the drawing, then choose the export below.')
          })}>Open in associated app…</button>
          <button className="btn" disabled={busy} onClick={() => void read(async () => {
            const [chosen] = await window.api.openFiles([{ name: 'Drawing export', extensions: ['pdf', 'dxf', 'mvr'] }])
            if (chosen) await loadDrawing(chosen, native.kind)
          })}>Choose companion export…</button>
          <button className="btn" disabled={busy} onClick={() => void read(async () => {
            const companions = await window.api.findDrawingCompanions(native.path)
            setNative({ ...native, companions })
          })}>Find matching exports</button>
        </div>
        {native.companions.map((name) => <button key={name} className="btn small" disabled={busy} onClick={() => void read(async () => {
          await loadDrawing(await window.api.readDrawingCompanion(native.path, name), native.kind)
        })}>Load {name}</button>)}
        {nativeNotice && <p role="status">{nativeNotice}</p>}
        <a href={nativeDrawingSources[native.kind].guide} target="_blank" rel="noreferrer">{nativeDrawingSources[native.kind].app} export guide</a>
      </section>}
      {file?.kind === 'image' && sheetImage && <>
        <Field label="Drawing scale"><div className="row"><span style={{ flex: 'none' }}>1 :</span><Num value={scale} min={1} onChange={setScale} /></div></Field>
        <img src={sheetImage} style={{ width: '100%', maxHeight: 320, objectFit: 'contain', background: '#fff' }} />
        <p className="hint">Image sheets are read with on-device text recognition (macOS). The scale comes from the title block, a scale bar or furniture sizes where the sheet gives one; otherwise the scale above is used. Confirm it with a known distance in Interpret venue drawings.</p>
      </>}
      {file?.kind === 'pdf' && pdfs.length > 0 && (
        <>
          <Field label="Drawing scale"><div className="row"><span style={{ flex: 'none' }}>1 :</span><Num value={scale} min={1} onChange={setScale} /></div></Field>
          <p className="hint">Choose the sheets to bring in. The first plan in the set is shown in the scene. Review all sheets in Interpret venue drawings.</p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: 8 }}>
            {pdfs.flatMap((document, i) => document.data.pages.map((pg) => {
              const key = i + ':' + pg.index
              return <label key={key} className="card" style={{ cursor: 'default', outline: pages.has(key) ? '1px solid var(--accent)' : 'none' }}>
                <img hidden={!pg.thumb} src={pg.thumb || undefined} style={{ width: '100%', background: '#fff' }} />
                <div className="chk"><input type="checkbox" checked={pages.has(key)} onChange={() => setPages((s) => { const n = new Set(s); n.has(key) ? n.delete(key) : n.add(key); return n })} /> {pdfs.length > 1 && document.name + ' · '}Page {pg.index} · {mmTxt((pg.widthPt / 72) * 0.0254 * scale)} wide</div>
              </label>
            }))}
          </div>
        </>
      )}
      {file?.kind === 'dxf' && dxf && (
        <>
          <Field label="Units">
            <select value={unitScale} onChange={(e) => setUnitScale(Number(e.target.value))}>
              <option value={0.001}>Millimetres</option><option value={0.01}>Centimetres</option><option value={1}>Metres</option><option value={0.0254}>Inches</option><option value={0.3048}>Feet</option>
            </select>
          </Field>
          <p className="hint">File says: {dxf.unitName}. Size: {((dxf.bounds.maxX - dxf.bounds.minX) * unitScale).toFixed(2)} × {((dxf.bounds.maxY - dxf.bounds.minY) * unitScale).toFixed(2)} m.</p>
          <label className="chk"><input type="checkbox" checked={centreDxf} onChange={(e) => setCentreDxf(e.target.checked)} /> Centre drawing and align its lowest Y to the downstage edge</label>
          <label className="chk"><input type="checkbox" checked={venueDxf} onChange={(e) => setVenueDxf(e.target.checked)} /> Read as a venue plan: walls, doors, seats and stage from named layers and blocks, plus the legend and printed heights and loads</label>
          {venueDxf && (() => {
            const roles = dxf.layers.map((l) => [l.name, dxfLayerRole(l.name)] as const).filter(([n, r]) => r && layers.has(n))
            return <p className="hint">{roles.length ? 'Layers recognised: ' + roles.map(([n, r]) => `${n} (${r})`).join(', ') + '.' : 'No layer names say walls, doors or seats; the room is traced from all picked layers.'} Untick layers like dimensions, hatching and text to get a cleaner room outline.</p>
          })()}
          <div className="btns"><button className="btn small" onClick={() => setLayers(new Set(dxf.layers.map((l) => l.name)))}>All</button><button className="btn small" onClick={() => setLayers(new Set())}>None</button></div>
          <div className="list" style={{ maxHeight: 320 }}>
            {dxf.layers.map((l) => (
              <label key={l.name} className="li"><input type="checkbox" checked={layers.has(l.name)} onChange={() => setLayers((s) => { const n = new Set(s); n.has(l.name) ? n.delete(l.name) : n.add(l.name); return n })} /><div className="t"><div className="a">{l.name}</div></div><span className="tag">{l.count}</span></label>
            ))}
          </div>
        </>
      )}
    </Modal>
  )
}

export { uid }

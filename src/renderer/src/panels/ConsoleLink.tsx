// Console link: ETC Eos and grandMA3 over OSC, PosiStageNet trackers and CITP peers.
import { useEffect, useMemo, useState } from 'react'
import { eosPaletteCommands, ma3PaletteCommands } from '../engine/focusPalettes'
import { listenPsn, psnTrackers, sendPsn, useLive } from '../lib/live'
import { useStore } from '../lib/store'
import type { FixtureObj } from '../lib/types'
import { Field } from './ui'

type EosEntry = Awaited<ReturnType<typeof window.api.linkEosPatch>>[number]
type Status = Awaited<ReturnType<typeof window.api.linkStatus>>

export interface PatchDiff { channel: number; console?: EosEntry; rig?: FixtureObj; state: 'match' | 'address' | 'console-only' | 'rig-only' }

/** Eos channels against the rig's fixture IDs: absolute DMX address on the console vs universe/address in the rig. */
export function comparePatch(fixtures: FixtureObj[], eos: EosEntry[]): PatchDiff[] {
  const out: PatchDiff[] = []
  const byFid = new Map(fixtures.map((f) => [f.fid, f]))
  const seen = new Set<number>()
  for (const e of eos.filter((x) => x.part <= 1)) {
    const f = byFid.get(e.channel)
    seen.add(e.channel)
    if (!f) { out.push({ channel: e.channel, console: e, state: 'console-only' }); continue }
    const abs = f.address ? (f.universe - 1) * 512 + f.address : 0
    out.push({ channel: e.channel, console: e, rig: f, state: abs === e.address ? 'match' : 'address' })
  }
  for (const f of fixtures) if (!seen.has(f.fid)) out.push({ channel: f.fid, rig: f, state: 'rig-only' })
  return out.sort((a, b) => a.channel - b.channel)
}

const addr = (abs: number) => (abs ? `${Math.floor((abs - 1) / 512) + 1}/${((abs - 1) % 512) + 1}` : '—')

export function ConsoleLinkPanel() {
  const project = useStore((s) => s.project)
  const commit = useStore((s) => s.commit)
  const live = useLive()
  const [host, setHost] = useState('192.168.1.10')
  const [tx, setTx] = useState(8000), [rx, setRx] = useState(8001)
  const [maHost, setMaHost] = useState('192.168.1.20'), [maPort, setMaPort] = useState(8000), [prefix, setPrefix] = useState('gma3')
  const [patch, setPatch] = useState<EosEntry[] | null>(null)
  const [msg, setMsg] = useState('')
  const [status, setStatus] = useState<Status | null>(null)
  const [psnIn, setPsnIn] = useState(false)
  useEffect(() => {
    const t = setInterval(() => void window.api.linkStatus().then(setStatus), 1000)
    return () => clearInterval(t)
  }, [])
  const fixtures = project.objects.filter((o): o is FixtureObj => o.kind === 'fixture')
  const diff = useMemo(() => (patch ? comparePatch(fixtures, patch) : []), [patch, fixtures])
  const run = async (f: () => Promise<unknown>) => { setMsg(''); try { await f() } catch (e) { setMsg((e as Error).message) } }
  const pals = project.focusPalettes ?? []
  const counts = { match: diff.filter((d) => d.state === 'match').length, address: diff.filter((d) => d.state === 'address').length, consoleOnly: diff.filter((d) => d.state === 'console-only').length, rigOnly: diff.filter((d) => d.state === 'rig-only').length }
  return (
    <section className="section">
      <h4>ETC Eos (OSC)</h4>
      <p className="hint">On the console: Setup → Show → Show Control → OSC: turn on OSC RX and TX, set the UDP receive port (8000) and transmit port (8001), and the OSC transmit IP to this computer.</p>
      <div className="btns">
        <Field label="Console IP"><input value={host} onChange={(e) => setHost(e.target.value)} /></Field>
        <Field label="Its RX port"><input type="number" value={tx} onChange={(e) => setTx(Number(e.target.value))} style={{ width: 80 }} /></Field>
        <Field label="Its TX port"><input type="number" value={rx} onChange={(e) => setRx(Number(e.target.value))} style={{ width: 80 }} /></Field>
        <button className="btn primary" onClick={() => void run(() => window.api.linkEosConnect(host, tx, rx))}>{status?.eos ? 'Reconnect' : 'Connect'}</button>
        <span className="hint">{status?.eos ? (status.eosReplying ? 'Connected, console replying' : 'Listening, no reply yet') : 'Not connected'}</span>
      </div>
      <div className="btns">
        <button className="btn" disabled={!status?.eos} onClick={() => void run(async () => setPatch(await window.api.linkEosPatch()))}>Pull patch from Eos</button>
        <button className="btn" disabled={!status?.eos || !pals.length} onClick={() => void run(async () => setMsg(`Sent ${await window.api.linkCommands('eos', eosPaletteCommands(project, pals).split('\n'))} command lines to Eos.`))}>Send focus palettes to Eos ({pals.length})</button>
      </div>
      {patch && <>
        <p className="hint">{patch.length} channels on the console · {counts.match} match · {counts.address} different address · {counts.consoleOnly} only on the console · {counts.rigOnly} only in the rig</p>
        {counts.address > 0 && <div className="btns"><button className="btn" onClick={() => commit((p) => {
          for (const d of diff) if (d.state === 'address' && d.console && d.console.address) {
            const f = p.objects.find((o) => o.id === d.rig!.id) as FixtureObj
            f.universe = Math.floor((d.console.address - 1) / 512) + 1; f.address = ((d.console.address - 1) % 512) + 1
          }
        })}>Use the console's addresses in the rig</button></div>}
        <div className="production-table"><table className="grid-table">
          <thead><tr><th>Chan</th><th>Console</th><th>Console address</th><th>Rig</th><th>Rig address</th><th></th></tr></thead>
          <tbody>{diff.map((d) => (
            <tr key={d.channel + d.state} style={{ color: d.state === 'match' ? undefined : 'var(--warn)' }}>
              <td>{d.channel}</td><td>{d.console ? `${d.console.label || d.console.model}` : '—'}</td><td>{d.console ? addr(d.console.address) : '—'}</td>
              <td>{d.rig?.name ?? '—'}</td><td>{d.rig ? addr(d.rig.address ? (d.rig.universe - 1) * 512 + d.rig.address : 0) : '—'}</td>
              <td>{{ match: 'OK', address: 'Address differs', 'console-only': 'Not in the rig', 'rig-only': 'Not on the console' }[d.state]}</td>
            </tr>
          ))}</tbody>
        </table></div>
      </>}

      <h4>grandMA3 (OSC)</h4>
      <p className="hint">On the console: Menu → In &amp; Out → OSC: add a line with this computer's IP, the port and the prefix, and turn on Receive and Receive Command.</p>
      <div className="btns">
        <Field label="Console IP"><input value={maHost} onChange={(e) => setMaHost(e.target.value)} /></Field>
        <Field label="Port"><input type="number" value={maPort} onChange={(e) => setMaPort(Number(e.target.value))} style={{ width: 80 }} /></Field>
        <Field label="Prefix"><input value={prefix} onChange={(e) => setPrefix(e.target.value)} style={{ width: 80 }} /></Field>
        <button className="btn" disabled={!pals.length} onClick={() => void run(async () => setMsg(`Sent ${await window.api.linkCommands('ma3', ma3PaletteCommands(project, pals).split('\n'), maHost, maPort, prefix)} command lines to grandMA3.`))}>Send focus palettes to grandMA3 ({pals.length})</button>
      </div>

      <h4>PosiStageNet</h4>
      <p className="hint">Sends focus points and performers as PSN trackers (multicast 236.10.10.10:56565, metres, y up), for console MArkers, follow-spot systems and media servers. Receiving shows a tracking system's trackers in 3D.</p>
      <div className="btns">
        <label className="chk"><input type="checkbox" checked={live.psnOut} onChange={(e) => void run(async () => { await window.api.linkPsnStart({ send: e.target.checked, receive: psnIn }); sendPsn(e.target.checked) })} /> Send trackers ({psnTrackers().length})</label>
        <label className="chk"><input type="checkbox" checked={psnIn} onChange={(e) => void run(async () => { setPsnIn(e.target.checked); await window.api.linkPsnStart({ send: live.psnOut, receive: e.target.checked }); listenPsn(e.target.checked) })} /> Receive trackers</label>
      </div>
      {live.trackers.length > 0 && <ul className="hint">{live.trackers.map((t) => <li key={t.id}>{t.id} {t.name}: {t.pos.x.toFixed(2)}, {t.pos.y.toFixed(2)}, {t.pos.z.toFixed(2)} m</li>)}</ul>}

      <h4>CITP</h4>
      <p className="hint">Announces OpenRig Studio on the network and lists the CITP peers it can hear: consoles, media servers and other visualisers.</p>
      <div className="btns">
        <label className="chk"><input type="checkbox" checked={!!status?.citp} onChange={(e) => void run(() => (e.target.checked ? window.api.linkCitpStart() : window.api.linkCitpStop()))} /> CITP on</label>
      </div>
      {status?.citp && (status.peers.length ? <ul className="hint">{status.peers.map((p) => <li key={p.host + p.name}>{p.name} · {p.type || 'peer'} · {p.host}{p.state ? ` · ${p.state}` : ''}</li>)}</ul> : <p className="hint">No peers heard yet.</p>)}
      {msg && <p role="status">{msg}</p>}
    </section>
  )
}

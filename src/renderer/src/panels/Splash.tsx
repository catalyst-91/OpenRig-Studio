// Opening splash and About panel: logo, version, copyright, licence and the disclosures a rigging
// tool must make. Shown at launch (closes itself) and from the About button.
import { useEffect, useState } from 'react'
import logo from '../assets/logo.png'

const YEAR = 2026

export const COMPONENTS = [
  ['Electron', 'MIT'], ['React', 'MIT'], ['three.js', 'MIT'], ['React Three Fiber and drei', 'MIT'], ['zustand', 'MIT'],
  ['PDF.js', 'Apache-2.0'], ['dxf-parser', 'MIT'], ['mp4-muxer', 'MIT'], ['Lucide icons', 'ISC']
] as const

export function Splash({ about, onClose }: { about?: boolean; onClose: () => void }) {
  const [version, setVersion] = useState('')
  const [details, setDetails] = useState(!!about)
  const [leaving, setLeaving] = useState(false)
  useEffect(() => { void window.api.appVersion?.().then(setVersion).catch(() => {}) }, [])
  const close = () => { setLeaving(true); setTimeout(onClose, 220) }
  useEffect(() => {
    if (about || details) return
    const t = setTimeout(close, 4500)
    return () => clearTimeout(t)
  }, [about, details]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' || (!details && !about)) close() }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [details, about]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className={'splash' + (leaving ? ' leaving' : '')} role="dialog" aria-modal="true" aria-label="About OpenRig Studio" onClick={() => !details && close()}>
      <div className="splash-card" onClick={(e) => details && e.stopPropagation()}>
        <div className="splash-head">
          <img src={logo} alt="" width={88} height={88} />
          <div>
            <h1>OpenRig Studio</h1>
            <p className="splash-tag">Rigging, lighting and show visualisation</p>
            <p className="splash-ver">Version {version || '…'}</p>
          </div>
        </div>
        <p className="splash-copy">© {YEAR} OpenRig Studio contributors. Free and open-source software released under the MIT Licence.</p>
        <div className="splash-warn">
          <b>Planning tool – not a substitute for a competent person.</b> Loads, rigging plans, structural, electrical and weather checks are
          estimates from the data you enter. Before use, have them verified by a qualified rigger or engineer against manufacturers' data,
          venue ratings and local regulations. Laser, pyrotechnic and special-effect previews are indicative only and are not a safety assessment.
        </div>
        {details ? <div className="splash-more">
          <p><b>No warranty.</b> The software is provided "as is", without warranty of any kind, express or implied. In no event shall the
            authors or copyright holders be liable for any claim, damages or other liability arising from its use.</p>
          <p><b>Trademarks.</b> Product and manufacturer names mentioned in the app (for example Vectorworks, grandMA, Depence, CAST Vivien,
            Layher and fixture brands) are trademarks of their owners. They are used only to describe compatibility; there is no affiliation or endorsement.</p>
          <p><b>Fixture and venue data.</b> Fixture profiles from GDTF Share and manufacturers, and imported venue drawings, remain under their owners' terms.</p>
          <p><b>Privacy.</b> Projects stay on this computer. The app checks GitHub for updates; it sends no project data.</p>
          <p><b>Open-source components</b> (each under its own licence):</p>
          <ul>{COMPONENTS.map(([name, lic]) => <li key={name}>{name} <span>{lic}</span></li>)}</ul>
        </div> : null}
        <div className="splash-foot">
          <button className="btn small" onClick={(e) => { e.stopPropagation(); setDetails(!details) }}>{details ? 'Hide licences and notices' : 'Licences and notices'}</button>
          <button className="btn small primary" onClick={(e) => { e.stopPropagation(); close() }}>{about ? 'Close' : 'Continue'}</button>
        </div>
      </div>
    </div>
  )
}

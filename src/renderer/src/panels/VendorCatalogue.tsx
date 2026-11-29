import { useMemo, useState } from 'react'
import { VENDOR_CATALOGUE } from '../library/db/vendorCatalogue'
import { Field } from './ui'

const PAGE_SIZE = 50

export function VendorCatalogue({ vendors, query, searchGdtf }: {
  vendors: string[]
  query: string
  searchGdtf?: (name: string, vendor: string) => void
}) {
  const [vendor, setVendor] = useState(vendors[0])
  const [page, setPage] = useState(0)
  const [origin, products] = VENDOR_CATALOGUE[vendor]
  const results = useMemo(() => {
    const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean)
    return products.filter(([name, path]) => words.every((word) => (name + ' ' + path).toLowerCase().includes(word)))
  }, [products, query])
  const current = Math.min(page, Math.max(0, Math.ceil(results.length / PAGE_SIZE) - 1))
  const from = current * PAGE_SIZE
  return <>
    <Field label="Catalogue">
      <select value={vendor} onChange={(e) => { setVendor(e.target.value); setPage(0) }}>
        {vendors.map((option) => <option key={option}>{option}</option>)}
      </select>
    </Field>
    <p className="hint">Product references and source links. {searchGdtf && 'Search GDTF Share for a fixture profile before placing it.'}</p>
    <div className="list" style={{ maxHeight: 320 }}>
      {results.slice(from, from + PAGE_SIZE).map(([name, path]) => (
        <div className="li" key={path + name}>
          <div className="t"><div className="a">{name}</div>
            <a href={origin + path} target="_blank" rel="noreferrer">Product source ↗</a>
          </div>
          {searchGdtf && <button className="btn small" onClick={() => searchGdtf(name, vendor)}>Find GDTF</button>}
        </div>
      ))}
      {!results.length && <p className="hint">No catalogue matches.</p>}
    </div>
    {results.length > 0 && <div className="btns">
      <button className="btn small" disabled={!current} onClick={() => setPage(current - 1)}>Previous</button>
      <span className="hint">{from + 1}–{Math.min(results.length, from + PAGE_SIZE)} of {results.length}</span>
      <button className="btn small" disabled={from + PAGE_SIZE >= results.length} onClick={() => setPage(current + 1)}>Next</button>
    </div>}
  </>
}

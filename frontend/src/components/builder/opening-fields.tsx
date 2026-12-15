import type { OpeningKind, OpeningSize } from '../../model/opening'

export type OpeningFields = Record<keyof OpeningSize, string> & { offset: string }

const labels = {
  offset: 'Distance from wall start', width: 'Width', height: 'Height', sillHeight: 'Height above floor',
} as const

export function fieldsForOpening(size: OpeningSize, offset = 0): OpeningFields {
  return { width: String(size.width), height: String(size.height), sillHeight: String(size.sillHeight), offset: String(offset) }
}

export function parseOpeningSize(kind: OpeningKind, fields: OpeningFields): OpeningSize | null {
  const { width, height, sillHeight } = fields
  const size = { width: Number(width), height: Number(height), sillHeight: kind === 'door' ? 0 : Number(sillHeight) }
  return width.trim() && height.trim() && (kind === 'door' || sillHeight.trim()) &&
    Object.values(size).every(Number.isFinite) && size.width > 0 && size.height > 0 && size.sillHeight >= 0 ? size : null
}

export function OpeningFieldsForm({ fields, kind, positioning, onChange }: {
  fields: OpeningFields; kind: OpeningKind; positioning: 'numeric' | 'plan' | 'perspective'
  onChange: (fields: OpeningFields) => void
}) {
  const keys: (keyof OpeningFields)[] = ['width', 'height']
  if (positioning === 'numeric') keys.unshift('offset')
  if (kind === 'window' && positioning !== 'perspective') keys.push('sillHeight')
  return <div className="form-grid">
    {keys.map((key) => <label key={key} className="field">{labels[key]} (m)
      <input className="input" type="number" step="any" min={0} required
        value={fields[key]} onChange={(event) => onChange({ ...fields, [key]: event.target.value })} />
    </label>)}
  </div>
}

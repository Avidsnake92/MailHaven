import React, { useEffect, useRef, useState } from 'react'
import { Loader2, Check } from 'lucide-react'
import api from '../services/api'
import { confirmDialog, notify, reportError, LoadError } from './Feedback'

// Policy di archiviazione di UNA casella: cosa archiviare (filtro) e quando togliere le email
// dall'IMAP. Usato sia in Sistema → Sincronizzazione sia dal pulsante a ingranaggio nella
// vista della casella. Ogni modifica si salva subito.
const selectClass = 'text-sm border border-gray-200 rounded-lg px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white'
const numClass = 'w-20 text-sm border border-gray-200 rounded-lg px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-blue-500'

export default function PolicyEditor({ mailbox }) {
  const [p, setP] = useState(null)        // null = in caricamento
  const [loadError, setLoadError] = useState('')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const savedTimer = useRef(null)

  const load = () => {
    setLoadError(''); setP(null)
    api.get(`/admin/mailboxes/${mailbox.id}/policy`)
      .then(r => setP(r.data || {}))
      .catch(e => setLoadError(`Impossibile caricare la policy: ${e.displayMessage || e.message}`))
  }
  useEffect(() => { load(); return () => clearTimeout(savedTimer.current) }, [mailbox.id])

  if (loadError) return <div className="p-4"><LoadError message={loadError} onRetry={load} /></div>
  if (!p) return <div className="p-6 flex justify-center"><Loader2 size={20} className="animate-spin text-gray-500" /></div>

  const filter = p.filter || {}
  const del = p.delete || {}

  // Salva subito. Se il server rifiuta, si torna al valore precedente e si mostra il motivo
  // (prima l'errore veniva ignorato e lo schermo sembrava salvato).
  const save = async (np) => {
    const prev = p
    setP(np); setSaving(true); setSaved(false)
    try {
      await api.put(`/admin/mailboxes/${mailbox.id}/policy`, np)
      setSaved(true)
      clearTimeout(savedTimer.current)
      savedTimer.current = setTimeout(() => setSaved(false), 2500)
    } catch (e) {
      setP(prev)
      reportError(e, 'Policy non salvata')
    } finally { setSaving(false) }
  }
  const saveFilter = (k, v) => save({ ...p, filter: { ...filter, [k]: v } })
  const saveDel = (k, v) => save({ ...p, delete: { ...del, [k]: v } })

  const applyNow = async () => {
    if (!(await confirmDialog({
      title: 'Applicare la policy alle email già archiviate?',
      message: `Casella: ${mailbox.email}\n\nLe email che rientrano nei criteri verranno ELIMINATE dal server IMAP (restano nell'archivio MailHaven).`,
      confirmLabel: 'Applica policy',
      danger: true,
    }))) return
    try {
      const res = await api.post(`/emails/apply-policy/${mailbox.id}`)
      notify(res.data.message, 'success')
    } catch (e) { reportError(e, 'Applicazione della policy') }
  }

  // Riga "più recenti di / antecedenti a": una checkbox, e se attiva il tipo (intervallo o data fissa)
  const dateRule = (label, prefix, defaultDays, unitLabel) => (
    <div className="space-y-1.5">
      <label className="flex items-center gap-2 cursor-pointer">
        <input type="checkbox" checked={!!filter[`${prefix}_enabled`]}
          onChange={e => saveFilter(`${prefix}_enabled`, e.target.checked)}
          className="w-4 h-4 rounded text-blue-600" />
        <span className="text-sm text-gray-700">{label}</span>
      </label>
      {filter[`${prefix}_enabled`] && (
        <div className="ml-6 flex items-center gap-2 flex-wrap">
          <select aria-label={unitLabel} value={filter[`${prefix}_type`] || 'days'}
            onChange={e => saveFilter(`${prefix}_type`, e.target.value)}
            className={selectClass + ' w-28'}>
            <option value="days">Intervallo</option>
            <option value="date">Data fissa</option>
          </select>
          {filter[`${prefix}_type`] === 'date' ? (
            <input type="date" aria-label={label} value={filter[prefix] || ''}
              onChange={e => saveFilter(prefix, e.target.value)}
              className="text-sm border border-gray-200 rounded-lg px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-blue-500" />
          ) : (
            <div className="flex items-center gap-1.5">
              <input type="number" min="1" max="3650" aria-label={`${label}: giorni`} value={filter[`${prefix}_days`] || defaultDays}
                onChange={e => saveFilter(`${prefix}_days`, parseInt(e.target.value))}
                className={numClass} />
              <span className="text-xs text-gray-500">giorni fa</span>
            </div>
          )}
        </div>
      )}
    </div>
  )

  return (
    <div className="p-4 space-y-5">
      {/* ── FILTRO ── */}
      <div>
        <p className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-3">Filtro — Cosa archiviare</p>
        <div className="space-y-3">
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={filter.include_unread !== false}
              onChange={e => saveFilter('include_unread', e.target.checked)}
              className="w-4 h-4 rounded text-blue-600" />
            <span className="text-sm text-gray-700">Archivia anche messaggi non letti</span>
          </label>
          {dateRule('Archivia solo messaggi più recenti di', 'date_from', 30, 'Unità della data iniziale')}
          {dateRule('Archivia solo messaggi antecedenti a', 'date_to', 90, 'Unità della data finale')}
        </div>
      </div>

      {/* ── ELIMINA ── */}
      <div className="border-t border-gray-100 pt-4">
        <p className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-3">Elimina — Quando rimuovere dall'IMAP</p>
        <div className="space-y-3">
          <select aria-label="Quando eliminare le email dall'IMAP" value={del.mode || 'never'}
            onChange={e => saveDel('mode', e.target.value)}
            className={selectClass}>
            <option value="never">Mai — mantieni sull'IMAP</option>
            <option value="immediately">Immediatamente dopo l'archiviazione</option>
            <option value="after_days">Almeno X giorni dopo l'archiviazione</option>
            <option value="older_than">Se il messaggio è antecedente a X giorni</option>
          </select>

          {(del.mode === 'after_days' || del.mode === 'older_than') && (
            <div className="flex items-center gap-2 ml-1">
              <input type="number" min="1" max="3650" aria-label="Giorni" value={del.days || 30}
                onChange={e => saveDel('days', parseInt(e.target.value))}
                className={numClass} />
              <span className="text-xs text-gray-500">giorni</span>
            </div>
          )}

          {del.mode && del.mode !== 'never' && (
            <label className="flex items-center gap-2 cursor-pointer mt-1">
              <input type="checkbox" checked={!!del.include_flagged}
                onChange={e => saveDel('include_flagged', e.target.checked)}
                className="w-4 h-4 rounded text-blue-600" />
              <span className="text-sm text-gray-700">Elimina anche i messaggi contrassegnati (flag)</span>
            </label>
          )}
        </div>
      </div>

      <p className="text-xs h-4" role="status">
        {saving && <span className="text-blue-600 flex items-center gap-1"><Loader2 size={11} className="animate-spin" /> Salvataggio…</span>}
        {!saving && saved && <span className="text-emerald-700 flex items-center gap-1"><Check size={12} /> Salvato</span>}
      </p>

      {/* ── Applica alle email già archiviate ── */}
      {del.mode && del.mode !== 'never' && (
        <div className="border-t border-gray-100 pt-3">
          <button onClick={applyNow}
            className="flex items-center gap-1.5 text-xs px-3 py-1.5 bg-amber-50 text-amber-700 border border-amber-200 rounded-lg hover:bg-amber-100 transition-colors font-medium">
            ⚡ Applica policy alle email già archiviate
          </button>
          <p className="text-xs text-gray-500 mt-1">Elimina dall'IMAP le email già in archivio che rientrano nei criteri configurati.</p>
        </div>
      )}
    </div>
  )
}

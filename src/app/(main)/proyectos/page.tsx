'use client'
import { useIdioma } from '@/shared/i18n/use-t'
import { usePaisFiltroStore } from '@/features/ui/pais-filtro-store'
import { logAudit, computarDiff } from '@/shared/lib/audit'
import { useState, useEffect } from 'react'
import ModuleHeader from '@/shared/components/module-header'
import { useProyectosStore, Proyecto } from '@/features/proyectos/store/proyectos-store'
import { useClientesStore } from '@/features/clientes/store/clientes-store'
import { useReferenceStore } from '@/features/referencias/store/reference-store'
import { useCurrentUserStore } from '@/features/usuarios-gestion/store/current-user-store'
import { usePermisos } from '@/shared/hooks/use-permisos'
import { fDate, todayColombia } from '@/shared/lib/format-date'
import { fmtMoney, setMonedaLocale } from '@/shared/lib/format-number'
import MoneyInput from '@/shared/components/money-input'
import { nextConsecutivo } from '@/shared/lib/consecutivo'
import SeguimientoPanel from '@/shared/components/seguimiento-panel'
import DocumentosPanel from '@/shared/components/documentos-panel'
import { Seguimiento } from '@/shared/types/seguimiento'
import { PAISES_ACTIVOS, esGlobal, etiquetaPais } from '@/shared/lib/paises'

const today = todayColombia()

const SITUACION_DEFAULT = ['En Planeación', 'En Ejecución', 'Suspendido', 'Finalizado', 'Cancelado']
const MONEDA_DEFAULT = ['Pesos Colombianos', 'Dólares', 'Euros']

const emptyProyecto = (codigo: string, responsable: string, pais: string): Proyecto => ({
  id: '', codigo, fecha_registro: today, codigo_proyecto: '',
  cliente_id: '', cliente_nombre: '', descripcion: '',
  fecha_estimada_inicio: '', fecha_real_inicio: '',
  es_consorcio: false, nombre_consorcio: '',
  responsable, monto_aprobado: 0, monto_cobrado: 0,
  tipo_moneda: 'Pesos Colombianos', situacion: 'En Planeación', seguimientos: [], pais,
})

export default function ProyectosPage() {
  const idioma = useIdioma()
  const es = idioma !== 'en'
  const currentUser = useCurrentUserStore(s => s.user)
  const paisUsuario = currentUser?.pais || ''
  const usuarioGlobal = esGlobal(paisUsuario)
  setMonedaLocale(paisUsuario) // formato de número sigue al país del usuario (igual que el símbolo)
  const permisos = usePermisos('proyectos')
  const { proyectos, addProyecto, updateProyecto, deleteProyecto } = useProyectosStore()
  const loadProyectos = useProyectosStore(s => s.loadProyectos)
  useEffect(() => { loadProyectos() }, [loadProyectos])
  const clientes = useClientesStore(s => s.clientes).filter(c => (c.situacion || '').toLowerCase() === 'activo')
  const allClientes = useClientesStore(s => s.clientes)
  const refData = useReferenceStore(s => s.data)

  const [selected, setSelected] = useState<Proyecto | null>(null)
  const [isForm, setIsForm] = useState(false)
  const [verLectura, setVerLectura] = useState(false)
  const [search, setSearch] = useState('')
  const filtroPais = usePaisFiltroStore(s => s.paisFiltro)
  const setFiltroPais = usePaisFiltroStore(s => s.setPaisFiltro)

  const refOptions = (table: string, fallback: string[]) => {
    const opts = (refData[table as keyof typeof refData] || []).filter(r => r.situacion).map(r => r.descripcion)
    return opts.length ? opts : fallback
  }

  const auditParams = () => ({
    usuario: currentUser?.usuario || 'desconocido',
    usuario_nombre: `${currentUser?.nombre || ''} ${currentUser?.apellido || ''}`.trim(),
    rol: currentUser?.rol || '',
    modulo: 'proyectos',
    pais: currentUser?.pais || '',
  })

  const filtered = proyectos.filter(p =>
    (!usuarioGlobal || !filtroPais || p.pais === filtroPais) &&
    (!search || p.codigo.toLowerCase().includes(search.toLowerCase()) ||
    p.codigo_proyecto.toLowerCase().includes(search.toLowerCase()) ||
    p.cliente_nombre.toLowerCase().includes(search.toLowerCase()) ||
    p.responsable.toLowerCase().includes(search.toLowerCase()))
  )

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault()
    if (!selected) return
    const cli = allClientes.find(c => c.id === selected.cliente_id)
    const toSave = { ...selected, cliente_nombre: cli?.razon_social || selected.cliente_nombre }
    if (toSave.id) {
      const _anterior = proyectos.find(x => x.id === toSave.id)
      updateProyecto(toSave.id, toSave)
      logAudit({ ...auditParams(), accion: 'MODIFICAR', registro_codigo: toSave.codigo, registro_nombre: toSave.codigo_proyecto, detalle: computarDiff(_anterior as unknown as Record<string, unknown>, toSave as unknown as Record<string, unknown>) })
    } else {
      addProyecto({ ...toSave, id: crypto.randomUUID(), fecha_registro: today, creado_por: `${currentUser?.nombre || ''} ${currentUser?.apellido || ''}`.trim() || (currentUser?.usuario || 'desconocido'), creado_por_usuario: currentUser?.usuario || '', creado_en: today })
      logAudit({ ...auditParams(), accion: 'CREAR', registro_codigo: toSave.codigo, registro_nombre: toSave.codigo_proyecto })
    }
    setIsForm(false); setSelected(null); setVerLectura(false)
  }

  const inputStyle: React.CSSProperties = { width: '100%', padding: '8px 12px', borderRadius: 8, background: '#ffffff', border: '1px solid #1e3a8a', color: '#1e3a8a', fontWeight: 600, fontSize: 13, outline: 'none' }
  const inputRO: React.CSSProperties = { ...inputStyle, opacity: 0.5 }
  const btnStyle: React.CSSProperties = { padding: '8px 16px', borderRadius: 8, border: 'none', cursor: 'pointer', fontSize: 13, fontWeight: 600 }
  const labelStyle: React.CSSProperties = { color: '#013978', fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }
  const situColor = (s: string): React.CSSProperties => {
    const map: Record<string, string> = { 'En Planeación': '#2563eb', 'En Ejecución': '#16a34a', 'Suspendido': '#f59e0b', 'Finalizado': '#059669', 'Cancelado': '#dc2626' }
    return { background: 'transparent', color: map[s] || '#6b7280', border: `1px solid ${map[s] || '#6b7280'}`, padding: '3px 10px', borderRadius: 20, fontSize: 11, fontWeight: 700, display: 'inline-block' }
  }

  // ── FORMULARIO (crear / editar / ver) ──
  if (isForm && selected) {
    return (
      <div>
        <button onClick={() => { setIsForm(false); setSelected(null); setVerLectura(false) }} style={{ ...btnStyle, background: '#000000', color: '#ffffff', border: '1px solid #333333', marginBottom: 16 }}>← Volver</button>
        <form onSubmit={handleSave} style={{ background: '#ffffff', borderRadius: 16, padding: 24, border: '1px solid #1e3a8a' }}>
          <h2 style={{ color: '#013978', fontSize: 18, fontWeight: 700, marginBottom: 20 }}>{verLectura ? 'Ver Proyecto' : selected.id ? 'Editar Proyecto' : 'Nuevo Proyecto'}</h2>
          <fieldset disabled={verLectura} style={{ border: 'none', padding: 0, margin: 0, minInlineSize: 'auto' }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 16 }}>
              <div>
                <label style={labelStyle}>{es ? 'Nro Proyecto *' : 'Project No. *'}</label>
                {verLectura ? <div className="ver-box">{selected.codigo || '—'}</div> : <input value={selected.codigo} readOnly style={inputRO} />}
              </div>
              <div>
                <label style={labelStyle}>{es ? 'Fecha Registro' : 'Registration Date'}</label>
                {verLectura ? <div className="ver-box">{fDate(selected.fecha_registro || today) || '—'}</div> : <input value={fDate(selected.fecha_registro || today)} readOnly style={inputRO} />}
              </div>
              <div>
                <label style={labelStyle}>{es ? 'Código Proyecto' : 'Project Code'}</label>
                {verLectura ? <div className="ver-box">{selected.codigo_proyecto || '—'}</div> : <input value={selected.codigo_proyecto} onChange={e => setSelected({ ...selected, codigo_proyecto: e.target.value.toUpperCase() })} placeholder="Código del proyecto..." style={inputStyle} />}
              </div>
              <div style={{ gridColumn: 'span 2' }}>
                <label style={labelStyle}>{es ? 'Cliente *' : 'Client *'}</label>
                {verLectura ? <div className="ver-box">{selected.cliente_nombre || '—'}</div> : <select value={selected.cliente_id} onChange={e => {
                  const cli = clientes.find(c => c.id === e.target.value)
                  setSelected({ ...selected, cliente_id: e.target.value, cliente_nombre: cli?.razon_social || '' })
                }} required style={inputStyle}>
                  <option value="">Seleccionar cliente...</option>
                  {selected.cliente_id && !clientes.some(c => c.id === selected.cliente_id) && (
                    <option value={selected.cliente_id}>{selected.cliente_nombre || '(cliente del registro)'}</option>
                  )}
                  {clientes.map(c => <option key={c.id} value={c.id}>{c.razon_social}</option>)}
                </select>}
              </div>
              <div>
                <label style={labelStyle}>{es ? 'Responsable del Proyecto' : 'Project Manager'}</label>
                {verLectura ? <div className="ver-box">{selected.responsable || '—'}</div> : <input value={selected.responsable} onChange={e => setSelected({ ...selected, responsable: e.target.value })} placeholder="Responsable..." style={inputStyle} />}
              </div>
              <div>
                <label style={labelStyle}>{es ? 'País' : 'Country'}{usuarioGlobal && ' *'}</label>
                {verLectura ? <div className="ver-box">{etiquetaPais(selected.pais)}</div> : usuarioGlobal ? (
                  <select value={selected.pais || ''} onChange={e => setSelected({ ...selected, pais: e.target.value })} style={inputStyle}>
                    {PAISES_ACTIVOS.map(p => <option key={p.codigo} value={p.codigo}>{p.bandera} {p.nombre}</option>)}
                  </select>
                ) : (
                  <div style={{ ...inputStyle, background: '#f1f5f9', color: '#64748b' }}>{etiquetaPais(selected.pais)}</div>
                )}
              </div>
              <div style={{ gridColumn: 'span 3' }}>
                <label style={labelStyle}>{es ? 'Descripción Detallada del Proyecto' : 'Detailed Project Description'}</label>
                {verLectura ? <div className="ver-box">{selected.descripcion || '—'}</div> : <textarea value={selected.descripcion} onChange={e => setSelected({ ...selected, descripcion: e.target.value })} rows={3} placeholder="Descripción del proyecto..." style={{ ...inputStyle, resize: 'vertical' }} />}
              </div>
              <div>
                <label style={labelStyle}>{es ? 'Fecha Estimada Inicio' : 'Estimated Start Date'}</label>
                {verLectura ? <div className="ver-box">{selected.fecha_estimada_inicio || '—'}</div> : <input type="date" value={selected.fecha_estimada_inicio} onChange={e => setSelected({ ...selected, fecha_estimada_inicio: e.target.value })} style={inputStyle} />}
              </div>
              <div>
                <label style={labelStyle}>{es ? 'Fecha Real Inicio' : 'Actual Start Date'}</label>
                {verLectura ? <div className="ver-box">{selected.fecha_real_inicio || '—'}</div> : <input type="date" value={selected.fecha_real_inicio} onChange={e => setSelected({ ...selected, fecha_real_inicio: e.target.value })} style={inputStyle} />}
              </div>
              <div>
                <label style={labelStyle}>{es ? '¿Es con Consorcio?' : 'Is it a Consortium?'}</label>
                {verLectura ? <div className="ver-box">{selected.es_consorcio ? 'Si' : 'No'}</div> : <select value={selected.es_consorcio ? 'Si' : 'No'} onChange={e => setSelected({ ...selected, es_consorcio: e.target.value === 'Si', nombre_consorcio: e.target.value === 'Si' ? selected.nombre_consorcio : '' })} style={inputStyle}>
                  <option value="No">No</option>
                  <option value="Si">Sí</option>
                </select>}
              </div>
              {selected.es_consorcio && (
                <div style={{ gridColumn: 'span 3' }}>
                  <label style={labelStyle}>{es ? 'Nombre del Consorcio' : 'Consortium Name'}</label>
                  {verLectura ? <div className="ver-box">{selected.nombre_consorcio || '—'}</div> : <input value={selected.nombre_consorcio} onChange={e => setSelected({ ...selected, nombre_consorcio: e.target.value.toUpperCase() })} placeholder="Nombre del consorcio..." style={inputStyle} />}
                </div>
              )}
              <div>
                <label style={labelStyle}>{es ? 'Tipo de Moneda' : 'Currency Type'}</label>
                {verLectura ? <div className="ver-box">{selected.tipo_moneda || '—'}</div> : <select value={selected.tipo_moneda} onChange={e => setSelected({ ...selected, tipo_moneda: e.target.value })} style={inputStyle}>
                  {refOptions('tipo_moneda', MONEDA_DEFAULT).map(o => <option key={o} value={o}>{o}</option>)}
                </select>}
              </div>
              <div>
                <label style={labelStyle}>{es ? 'Monto Aprobado' : 'Approved Amount'}</label>
                <MoneyInput value={selected.monto_aprobado || 0} onChange={n => setSelected({ ...selected, monto_aprobado: n })} placeholder="0" style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>{es ? 'Monto Cobrado' : 'Collected Amount'}</label>
                <MoneyInput value={selected.monto_cobrado || 0} onChange={n => setSelected({ ...selected, monto_cobrado: n })} placeholder="0" style={inputStyle} />
              </div>
              <div>
                <label style={labelStyle}>{es ? 'Situación' : 'Status'}</label>
                {verLectura ? <div className="ver-box">{selected.situacion || '—'}</div> : <select value={selected.situacion} onChange={e => setSelected({ ...selected, situacion: e.target.value })} style={inputStyle}>
                  {refOptions('situacion_proyecto', SITUACION_DEFAULT).map(o => <option key={o} value={o}>{o}</option>)}
                </select>}
              </div>
            </div>
          </fieldset>
          {verLectura && (
            <p style={{ color: '#000000', fontSize: 13, fontWeight: 700, marginTop: 14 }}>
              👤 Creado por: {selected.creado_por || '—'}{selected.creado_por_usuario ? ` (${selected.creado_por_usuario})` : ''}{selected.creado_en ? ` · ${selected.creado_en}` : ''}
            </p>
          )}
          <div style={{ display: 'flex', gap: 10, marginTop: 20 }}>
            {!verLectura && <button type="submit" style={{ ...btnStyle, background: '#1e3a8a', color: '#ffffff' }}>Guardar</button>}
            <button type="button" onClick={() => { setIsForm(false); setSelected(null); setVerLectura(false) }} style={{ ...btnStyle, background: '#64748b', color: '#ffffff' }}>{verLectura ? 'Volver' : 'Cancelar'}</button>
          </div>
        </form>
        {selected.id && (
          <>
            <SeguimientoPanel
              seguimientos={selected.seguimientos || []}
              usuario={`${currentUser?.nombre} ${currentUser?.apellido}`}
              situacionActual={selected.situacion}
              situacionOpciones={refOptions('situacion_proyecto', SITUACION_DEFAULT)}
              readOnly={verLectura}
              onAdd={(seg: Seguimiento) => {
                const updated = { ...selected, situacion: seg.situacion, seguimientos: [...(selected.seguimientos || []), seg] }
                updateProyecto(selected.id, updated); setSelected(updated)
              }}
            />
            <DocumentosPanel modulo="proyectos" registroId={selected.id} />
          </>
        )}
      </div>
    )
  }

  // ── VISTA PRINCIPAL ──
  return (
    <div>
      <ModuleHeader title={es ? 'Proyectos' : 'Projects'} subtitle={es ? 'Gestión de proyectos' : 'Project management'} />
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, gap: 12, flexWrap: 'wrap' }}>
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar por código, cliente o responsable..." style={{ ...inputStyle, maxWidth: 360 }} />
        {usuarioGlobal && (
          <select value={filtroPais} onChange={e => setFiltroPais(e.target.value)} className="pais-filtro" style={{ ...inputStyle, maxWidth: 220 }}>
            <option value="">🌎 Todos los países</option>
            {PAISES_ACTIVOS.map(p => <option key={p.codigo} value={p.codigo}>{p.bandera} {p.nombre}</option>)}
          </select>
        )}
        {permisos.crear && (
          <button onClick={() => { setSelected(emptyProyecto(nextConsecutivo('PRY-', proyectos.map(p => p.codigo)).codigo, `${currentUser?.nombre || ''} ${currentUser?.apellido || ''}`.trim(), usuarioGlobal ? (PAISES_ACTIVOS[0]?.codigo || 'Colombia') : paisUsuario)); setVerLectura(false); setIsForm(true) }} style={{ ...btnStyle, background: '#1e3a8a', color: '#ffffff' }}>+ Nuevo Proyecto</button>
        )}
      </div>

      <div style={{ borderRadius: 12, border: '1px solid #1e3a8a', overflow: 'hidden' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              {['Nro', 'Código', 'Cliente', 'Responsable', 'País', 'Monto Aprobado', 'Situación', 'Acciones'].map(h => (
                <th key={h} style={{ padding: '12px 14px', background: '#1e3a8a', color: '#fff', fontSize: 12, textAlign: 'left' }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered.map((p, i) => (
              <tr key={p.id} style={{ background: i % 2 === 0 ? '#f8fafc' : '#fff' }}>
                <td style={{ padding: '8px 12px', borderBottom: '1px solid #e2e8f0', color: '#000', fontSize: 13, fontFamily: 'monospace' }}>{p.codigo}</td>
                <td style={{ padding: '8px 12px', borderBottom: '1px solid #e2e8f0', color: '#000', fontSize: 13, fontWeight: 600 }}>{p.codigo_proyecto || '—'}</td>
                <td style={{ padding: '8px 12px', borderBottom: '1px solid #e2e8f0', color: '#000', fontSize: 13 }}>{p.cliente_nombre || '—'}</td>
                <td style={{ padding: '8px 12px', borderBottom: '1px solid #e2e8f0', color: '#000', fontSize: 13 }}>{p.responsable || '—'}</td>
                <td style={{ padding: '8px 12px', borderBottom: '1px solid #e2e8f0', color: '#000', fontSize: 13, whiteSpace: 'nowrap' }}>{etiquetaPais(p.pais)}</td>
                <td style={{ padding: '8px 12px', borderBottom: '1px solid #e2e8f0', color: '#000', fontSize: 13, textAlign: 'right' }}>{fmtMoney(p.monto_aprobado || 0, p.tipo_moneda)}</td>
                <td style={{ padding: '8px 12px', borderBottom: '1px solid #e2e8f0' }}><span style={situColor(p.situacion)}>{p.situacion}</span></td>
                <td style={{ padding: '8px 12px', borderBottom: '1px solid #e2e8f0' }}>
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                    <button onClick={() => { setSelected(p); setVerLectura(true); setIsForm(true) }} style={{ ...btnStyle, padding: '3px 10px', fontSize: 10, background: '#ea580c', color: '#ffffff', border: '1px solid #f97316' }}>Ver</button>
                    {permisos.editar && <button onClick={() => { setSelected(p); setVerLectura(false); setIsForm(true) }} style={{ ...btnStyle, padding: '3px 10px', fontSize: 10, background: '#2563eb', color: '#ffffff', border: '1px solid #3b82f6' }}>Editar</button>}
                    {permisos.eliminar && <button onClick={() => { if (confirm(`¿Eliminar el proyecto ${p.codigo}?`)) { deleteProyecto(p.id); logAudit({ ...auditParams(), accion: 'ELIMINAR', registro_codigo: p.codigo, registro_nombre: p.codigo_proyecto }) } }} style={{ ...btnStyle, padding: '3px 10px', fontSize: 10, background: '#dc2626', color: '#ffffff', border: '1px solid #ef4444' }}>Eliminar</button>}
                  </div>
                </td>
              </tr>
            ))}
            {filtered.length === 0 && <tr><td colSpan={8} style={{ padding: 32, textAlign: 'center', color: '#013978', fontSize: 14 }}>No hay proyectos registrados</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  )
}

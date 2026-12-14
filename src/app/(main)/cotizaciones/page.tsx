'use client'
import { logAudit, computarDiff } from '@/shared/lib/audit'
import { usePaisFiltroStore } from '@/features/ui/pais-filtro-store'
import { useState, useEffect } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import ModuleHeader from '@/shared/components/module-header'
import { useCotizacionesStore, Cotizacion, DetalleCotizacion } from '@/features/cotizaciones/store/cotizaciones-store'
import { useClientesStore } from '@/features/clientes/store/clientes-store'
import { useContactosStore } from '@/features/contactos/store/contactos-store'
import { useOportunidadesStore } from '@/features/oportunidades/store/oportunidades-store'
import { useProductosStore } from '@/features/productos/store/productos-store'
import { useReferenceStore } from '@/features/referencias/store/reference-store'
import { useCurrentUserStore } from '@/features/usuarios-gestion/store/current-user-store'
import { useEmpresaStore } from '@/features/empresa/store/empresa-store'
import { usePermisos } from '@/shared/hooks/use-permisos'
import { monedaSimbolo, setMonedaLocale, getMonedaLocale, localeDeMoneda } from '@/shared/lib/format-number'
import { fDate, todayColombia } from '@/shared/lib/format-date'
import { nextConsecutivo } from '@/shared/lib/consecutivo'
import ReportPanel from '@/shared/components/report-panel'
import SeguimientoPanel from '@/shared/components/seguimiento-panel'
import DocumentosPanel from '@/shared/components/documentos-panel'
import { useAsistenteStore } from '@/shared/stores/asistente-store'
import { useT, useIdioma, useTStatus } from '@/shared/i18n/use-t'
import { Seguimiento } from '@/shared/types/seguimiento'
import { buildWhatsAppLink, isValidPhone } from '@/shared/lib/whatsapp'
import { PAISES_ACTIVOS, esGlobal, etiquetaPais, monedaDePais } from '@/shared/lib/paises'

// En Cotizaciones los MONTOS se muestran SIN decimales y con el formato de miles de
// SU moneda (tipo_moneda), igual en todo país. Las CANTIDADES conservan sus 2 decimales.
const fmtMoney = (n: number, tipoMoneda?: string) => Math.round(Number(n) || 0).toLocaleString(tipoMoneda ? localeDeMoneda(tipoMoneda) : getMonedaLocale(), { minimumFractionDigits: 0, maximumFractionDigits: 0 })
const fmtCant = (n: number) => (Number(n) || 0).toLocaleString(getMonedaLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })

// Campo numérico de Cotizaciones: muestra 2 decimales cuando NO está enfocado
// (ej. 1,000.00) y permite editar con decimales libremente al entrar. No altera el dato.
function NumInput({ value, onChange, placeholder, align, style }: {
  value: number
  onChange: (n: number) => void
  placeholder?: string
  align?: 'left' | 'right' | 'center'
  style?: React.CSSProperties
}) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState('')
  // value de un <input> editable acoplado al parser replace(/[^0-9.]/g,'') → SIEMPRE en-US (dígitos+punto); localizarlo corrompería el dato.
  const fmt = value ? (Number(value) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ''
  return (
    <input
      type="text"
      inputMode="decimal"
      value={editing ? text : fmt}
      placeholder={placeholder}
      onFocus={() => { setEditing(true); setText(value ? String(value) : '') }}
      onChange={e => { const raw = e.target.value.replace(/[^0-9.]/g, ''); setText(raw); onChange(parseFloat(raw) || 0) }}
      onBlur={() => setEditing(false)}
      style={{ ...style, textAlign: align }}
    />
  )
}

const today = todayColombia()

const emptyDetalle = (): DetalleCotizacion => ({
  id: crypto.randomUUID(), producto_id: '', codigo_producto: '', descripcion: '',
  cantidad: 1, precio_unitario: 0, unidad_medida: 'Unidad', descuento_pct: 0, subtotal: 0, tipo_fiscal: 'bien',
})

const emptyCotizacion = (codigo: string, nro: number, responsable: string, pais: string): Cotizacion => ({
  id: '', codigo, nro, fecha_emision: today,
  fecha_vencimiento: '', cliente_id: '', cliente_nombre: '', contacto_id: '', contacto_nombre: '',
  oportunidad_id: '', oportunidad_nombre: '', categoria: '', tipo_moneda: monedaDePais(pais).nombre,
  condicion_pago: 'Contado', pct_impuesto: 19, aiu_activo: false, aiu_admin_pct: 0, aiu_imprev_pct: 0, aiu_utilidad_pct: 0, aiu_base_iva: 'utilidad', mezclado_activo: false, iva_servicios_pct: 19, observaciones: '', detalles: [emptyDetalle()],
  situacion: 'En Construcción', responsable, vendedor: '', fecha_registro: today, seguimientos: [], pais,
})

// El AIU aplica cuando el Tipo de Cotización es "Construcción" (sin/ con tilde, may/min).
const esConstruccion = (cat?: string) =>
  (cat || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').includes('construc')
// AIU (Administración/Imprevistos/Utilidad + IVA sobre la utilidad): Construcción o Servicio.
// Se dispara por `aiu_activo` (lo marca el Tipo de Cotización en Colombia) o por categoría Construcción,
// así las cotizaciones antiguas (aiu_activo indefinido) NO cambian su cálculo.
const esAIU = (c: { categoria?: string; aiu_activo?: boolean }) => esConstruccion(c.categoria) || !!c.aiu_activo

const calcTotals = (cot: Cotizacion) => {
  const subtotal = cot.detalles.reduce((s, d) => s + d.subtotal, 0)
  // ── Modelo MEZCLADO (solo Colombia) ──────────────────────────────────────
  // Bienes → IVA sobre su valor (pct_impuesto, puede ser 0% p.ej. Zona Franca).
  // Servicios → AIU sobre su costo directo + IVA solo sobre la Utilidad.
  // Total General = (bienes + IVA bienes) + (servicios + AIU + IVA utilidad).
  if (cot.mezclado_activo) {
    const cdServ = cot.detalles.filter(d => d.tipo_fiscal === 'servicio').reduce((s, d) => s + d.subtotal, 0)
    const cdBienes = subtotal - cdServ
    const admin = cdServ * ((cot.aiu_admin_pct || 0) / 100)
    const imprev = cdServ * ((cot.aiu_imprev_pct || 0) / 100)
    const utilidad = cdServ * ((cot.aiu_utilidad_pct || 0) / 100)
    const aiuTotal = admin + imprev + utilidad
    const ivaBienes = cdBienes * ((cot.pct_impuesto || 0) / 100)
    const ivaServ = utilidad * (((cot.iva_servicios_pct ?? 19)) / 100)
    const impuesto = ivaBienes + ivaServ
    return { subtotal, cdBienes, cdServ, admin, imprev, utilidad, aiuTotal, ivaBienes, ivaServ, impuesto, total: subtotal + aiuTotal + impuesto, mezclado: true }
  }
  if (esAIU(cot)) {
    // Cada componente = Subtotal × porcentaje.
    const admin = subtotal * ((cot.aiu_admin_pct || 0) / 100)
    const imprev = subtotal * ((cot.aiu_imprev_pct || 0) / 100)
    const utilidad = subtotal * ((cot.aiu_utilidad_pct || 0) / 100)
    const aiuTotal = admin + imprev + utilidad
    // El IVA se liquida solo sobre la Utilidad (estándar de obra/construcción en Colombia).
    const impuesto = utilidad * ((cot.pct_impuesto || 0) / 100)
    // Total General = Subtotal + Administración + Imprevistos + Utilidad + IVA.
    return { subtotal, cdBienes: 0, cdServ: subtotal, admin, imprev, utilidad, aiuTotal, ivaBienes: 0, ivaServ: impuesto, impuesto, total: subtotal + aiuTotal + impuesto, mezclado: false }
  }
  const impuesto = subtotal * ((cot.pct_impuesto || 0) / 100)
  return { subtotal, cdBienes: subtotal, cdServ: 0, admin: 0, imprev: 0, utilidad: 0, aiuTotal: 0, ivaBienes: impuesto, ivaServ: 0, impuesto, total: subtotal + impuesto, mezclado: false }
}

export default function CotizacionesPage() {
  const t = useT()
  const ts = useTStatus()
  const idioma = useIdioma()
  const permisos = usePermisos('cotizaciones')
  const currentUser = useCurrentUserStore(s => s.user)
  const paisUsuario = currentUser?.pais || ''
  const usuarioGlobal = esGlobal(paisUsuario)
  setMonedaLocale(paisUsuario) // formato de número sigue al país del usuario (igual que el símbolo)
  const { cotizaciones, addCotizacion, updateCotizacion, deleteCotizacion } = useCotizacionesStore()
  const loadCotizaciones = useCotizacionesStore(s => s.loadCotizaciones)
  const allClientes = useClientesStore(s => s.clientes)
  const clientes = allClientes.filter(c => c.situacion === 'Activo')
  const allContactos = useContactosStore(s => s.contactos).filter(c => c.situacion === 'Activo')
  const oportunidades = useOportunidadesStore(s => s.oportunidades)
  const productos = useProductosStore(s => s.productos).filter(p => p.situacion === 'Activo')
  const refData = useReferenceStore(s => s.data)
  const vendedores = useReferenceStore(s => s.vendedores).filter(v => v.situacion)
  const empresas = useEmpresaStore(s => s.empresas)
  const empresa = empresas[0]

  const [selected, setSelected] = useState<Cotizacion | null>(null)
  const [isForm, setIsForm] = useState(false)
  const [viewDetail, setViewDetail] = useState<Cotizacion | null>(null)
  const [verLectura, setVerLectura] = useState(false)
  const [tab, setTab] = useState<'registros' | 'reportes'>('registros')
  const [search, setSearch] = useState('')
  const filtroPais = usePaisFiltroStore(s => s.paisFiltro)
  const setFiltroPais = usePaisFiltroStore(s => s.setPaisFiltro)
  const [searchProd, setSearchProd] = useState('')
  const [showProductos, setShowProductos] = useState(false)
  const { pendingSearch, pendingAction, clearPending } = useAsistenteStore()
  const searchParams = useSearchParams()
  const router = useRouter()
  useEffect(() => { loadCotizaciones() }, [loadCotizaciones])
  useEffect(() => {
    if (pendingSearch) setSearch(pendingSearch)
    if (pendingAction === 'nuevo') { iniciarNuevaCotizacion() }
    if (pendingSearch || pendingAction) clearPending()
  }, [])

  useEffect(() => {
    const openId = searchParams.get('open')
    if (openId) {
      const c = cotizaciones.find(x => x.id === openId)
      if (c) setViewDetail(c)
    }
  }, [searchParams, cotizaciones])
  const [emailModal, setEmailModal] = useState<Cotizacion | null>(null)
  const [emailTo, setEmailTo] = useState('')
  const [emailAsunto, setEmailAsunto] = useState('')
  const [emailMsg, setEmailMsg] = useState('')
  const [sending, setSending] = useState(false)

  const filtered = cotizaciones.filter(c =>
    (!usuarioGlobal || !filtroPais || c.pais === filtroPais) &&
    (!search || c.codigo.toLowerCase().includes(search.toLowerCase()) ||
    c.cliente_nombre.toLowerCase().includes(search.toLowerCase()))
  )

  const recalcDetalle = (d: DetalleCotizacion): DetalleCotizacion => {
    const bruto = d.cantidad * d.precio_unitario
    const desc = bruto * (d.descuento_pct / 100)
    return { ...d, subtotal: bruto - desc }
  }

  const updateDetalle = (idx: number, field: string, value: string | number) => {
    if (!selected) return
    const detalles = [...selected.detalles]
    detalles[idx] = recalcDetalle({ ...detalles[idx], [field]: value })
    setSelected({ ...selected, detalles })
  }

  const removeDetalle = (idx: number) => {
    if (!selected) return
    const detalles = selected.detalles.filter((_, i) => i !== idx)
    setSelected({ ...selected, detalles: detalles.length ? detalles : [emptyDetalle()] })
  }

  const auditParams = () => ({
    usuario: currentUser?.usuario || 'desconocido',
    usuario_nombre: `${currentUser?.nombre || ''} ${currentUser?.apellido || ''}`.trim(),
    rol: currentUser?.rol || '',
    modulo: 'cotizaciones',
  })

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault()
    if (!selected) return
    const cli = clientes.find(c => c.id === selected.cliente_id)
    const con = allContactos.find(c => c.id === selected.contacto_id)
    const opo = oportunidades.find(o => o.id === selected.oportunidad_id)
    const toSave = {
      ...selected,
      cliente_nombre: cli?.razon_social || selected.cliente_nombre,
      contacto_nombre: con ? `${con.nombre} ${con.apellido}` : selected.contacto_nombre,
      oportunidad_nombre: opo?.proyecto || selected.oportunidad_nombre,
    }
    if (toSave.id) { const _anterior = cotizaciones.find(x => x.id === toSave.id); updateCotizacion(toSave.id, toSave); logAudit({ ...auditParams(), accion: "MODIFICAR", registro_codigo: toSave.codigo, registro_nombre: toSave.cliente_nombre, detalle: computarDiff(_anterior as unknown as Record<string, unknown>, toSave as unknown as Record<string, unknown>) }) }
    else { addCotizacion({ ...toSave, id: crypto.randomUUID(), fecha_registro: today, creado_por: `${currentUser?.nombre || ''} ${currentUser?.apellido || ''}`.trim() || (currentUser?.usuario || 'desconocido'), creado_por_usuario: currentUser?.usuario || '', creado_en: today }); logAudit({ ...auditParams(), accion: "CREAR", registro_codigo: toSave.codigo, registro_nombre: toSave.cliente_nombre }) }
    setIsForm(false); setSelected(null)
  }

  // Nueva cotización: el modelo (Construcción/Servicio/Mezclada) se elige en el
  // campo "Tipo de Cotización" del formulario (en Colombia).
  const iniciarNuevaCotizacion = () => {
    const nc = nextConsecutivo('COT-', cotizaciones.map(c => c.codigo))
    const paisNueva = usuarioGlobal ? (PAISES_ACTIVOS[0]?.codigo || 'Colombia') : paisUsuario
    setSelected(emptyCotizacion(nc.codigo, nc.nro, `${currentUser?.nombre || ''} ${currentUser?.apellido || ''}`.trim(), paisNueva))
    setIsForm(true)
  }

  const handleSendEmail = async () => {
    if (!emailModal || !emailTo) return
    setSending(true)
    try {
      const cli = clientes.find(c => c.id === emailModal.cliente_id)
      const clienteData = cli ? {
        razon_social: cli.razon_social,
        tipo_identificacion: cli.tipo_identificacion,
        nro_documento: cli.nro_documento,
        direccion: cli.direccion,
        ciudad: cli.ciudad,
        pais: cli.pais,
      } : null
      const empresaData = empresa ? {
        nombre: empresa.nombre,
        nro_documento: empresa.nro_documento,
        direccion: empresa.direccion,
        ciudad: empresa.ciudad,
        logo_url: empresa.logo_url,
      } : null
      const res = await fetch('/api/send-cotizacion-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: emailTo, asunto: emailAsunto || `Cotización ${emailModal.codigo}`, mensaje: emailMsg, cotizacion: emailModal, cliente: clienteData, empresa: empresaData }),
      })
      const data = await res.json()
      if (data.success) {
        updateCotizacion(emailModal.id, { situacion: 'Enviada' })
        alert('Cotización enviada correctamente')
        setEmailModal(null)
      } else {
        alert(data.error || 'Error al enviar')
      }
    } catch { alert('Error de conexión') }
    finally { setSending(false) }
  }

  const generatePDF = (cot: Cotizacion) => {
    const { subtotal, impuesto, total, admin, imprev, utilidad, cdBienes, cdServ, ivaBienes, ivaServ, mezclado } = calcTotals(cot)
    const cli = clientes.find(c => c.id === cot.cliente_id)
    const sym = monedaSimbolo(cot.tipo_moneda)
    const rows = cot.detalles.filter(d => d.producto_id || d.tipo_fiscal === 'servicio').map((d, i) => `
      <tr style="background:${i % 2 === 0 ? '#f9fafb' : '#fff'}">
        <td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;font-family:monospace;font-size:12px">${d.tipo_fiscal === 'servicio' && !d.producto_id ? 'SERVICIO' : d.codigo_producto}</td>
        <td style="padding:8px 12px;border-bottom:1px solid #e5e7eb">${d.descripcion}${mezclado && d.tipo_fiscal === 'servicio' ? ' (Servicio)' : ''}</td>
        <td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;text-align:center">${fmtCant(d.cantidad)}</td>
        <td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;text-align:center">${d.unidad_medida}</td>
        <td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;text-align:right">${sym}${fmtMoney(d.precio_unitario, cot.tipo_moneda)}</td>
        <td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;text-align:center">${d.descuento_pct}%</td>
        <td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;text-align:right;font-weight:600">${sym}${fmtMoney(d.subtotal, cot.tipo_moneda)}</td>
      </tr>`).join('')
    const emp = empresa
    const html = `<!DOCTYPE html><html><head><title>Cotización ${cot.codigo}</title>
      <style>*{margin:0;padding:0;box-sizing:border-box}body{font-family:'Segoe UI',Arial;font-size:13px;padding:32px}</style></head><body>
      <div style="display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid #1e1b4b;padding-bottom:20px;margin-bottom:24px;gap:20px">
        <div style="display:flex;align-items:flex-start;gap:16px;flex:1">
          ${emp?.logo_url ? `<img src="${emp.logo_url}" alt="Logo" style="width:80px;height:80px;object-fit:contain;border-radius:10px"/>` : ''}
          <div>
            ${emp ? `<h2 style="font-size:18px;color:#1e1b4b;font-weight:800">${emp.nombre}</h2>
            <p style="color:#6b7280;font-size:12px">${emp.direccion || ''}${emp.ciudad ? ', ' + emp.ciudad : ''}</p>
            <p style="color:#6b7280;font-size:12px">NIT: ${emp.nro_documento || ''}</p>` : ''}
            <h1 style="font-size:22px;color:#8b0000;margin-top:12px;font-weight:900">COTIZACIÓN</h1>
            <p style="font-family:monospace;font-size:18px;font-weight:900;color:#8b0000">${cot.codigo}</p>
          </div>
        </div>
        <div style="text-align:right"><p style="font-size:16px;font-weight:600;color:#1e3a8a">Fecha: ${fDate(cot.fecha_emision)}</p><p style="font-size:16px;font-weight:600;color:#1e3a8a">Vence: ${fDate(cot.fecha_vencimiento)}</p></div>
      </div>
      <div style="background:#f9fafb;padding:16px;border-radius:8px;margin-bottom:24px;border:1px solid #e5e7eb">
        <p style="color:#1e3a8a;font-size:11px;font-weight:700;margin-bottom:8px;font-weight:700">DATOS DEL CLIENTE</p>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
          <div><p style="color:#1e3a8a;font-size:11px;font-weight:700">EMPRESA</p><p style="font-weight:700">${cot.cliente_nombre}</p></div>
          <div><p style="color:#1e3a8a;font-size:11px;font-weight:700">TIPO ID / NRO DOCUMENTO</p><p style="font-weight:700">${cli?.tipo_identificacion || '—'} ${cli?.nro_documento || '—'}</p></div>
          <div><p style="color:#1e3a8a;font-size:11px;font-weight:700">DIRECCIÓN</p><p>${cli?.direccion || '—'}</p></div>
          <div><p style="color:#1e3a8a;font-size:11px;font-weight:700">CIUDAD</p><p>${cli?.ciudad || '—'}</p></div>
          <div><p style="color:#1e3a8a;font-size:11px;font-weight:700">PAÍS</p><p>${cli?.pais || '—'}</p></div>
          <div><p style="color:#1e3a8a;font-size:11px;font-weight:700">CONTACTO</p><p>${cot.contacto_nombre || '—'}</p></div>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:16px;margin-bottom:24px">
        <div><p style="color:#1e3a8a;font-size:11px;font-weight:700">CONDICIÓN DE PAGO</p><p>${cot.condicion_pago}</p></div>
        <div><p style="color:#1e3a8a;font-size:11px;font-weight:700">MONEDA</p><p>${cot.tipo_moneda || 'Pesos Colombianos'}</p></div>
        <div><p style="color:#1e3a8a;font-size:11px;font-weight:700">VENDEDOR</p><p>${cot.vendedor || '—'}</p></div>
      </div>
      <table style="width:100%;border-collapse:collapse;margin-bottom:24px">
        <thead><tr style="background:#1e1b4b">
          ${['Código','Descripción','Cant.','Unidad','Precio Unit.','Desc.','Subtotal'].map(h => `<th style="padding:10px 12px;color:#fff;font-size:11px;text-align:left">${h}</th>`).join('')}
        </tr></thead><tbody>${rows}</tbody>
      </table>
      <div style="text-align:right;margin-bottom:24px">
        <p>Subtotal: <strong>${sym}${fmtMoney(subtotal, cot.tipo_moneda)}</strong></p>
        <br/>
        ${mezclado ? `
        <p>Costo Directo Bienes: <strong>${sym}${fmtMoney(cdBienes, cot.tipo_moneda)}</strong></p>
        <br/>
        <p>IVA Bienes (${cot.pct_impuesto}%): <strong>${sym}${fmtMoney(ivaBienes, cot.tipo_moneda)}</strong></p>
        <br/>
        <p>Costo Directo Servicios: <strong>${sym}${fmtMoney(cdServ, cot.tipo_moneda)}</strong></p>
        <br/>
        <p>Administración (${cot.aiu_admin_pct || 0}%): <strong>${sym}${fmtMoney(admin, cot.tipo_moneda)}</strong></p>
        <br/>
        <p>Imprevistos (${cot.aiu_imprev_pct || 0}%): <strong>${sym}${fmtMoney(imprev, cot.tipo_moneda)}</strong></p>
        <br/>
        <p>Utilidad (${cot.aiu_utilidad_pct || 0}%): <strong>${sym}${fmtMoney(utilidad, cot.tipo_moneda)}</strong></p>
        <br/>
        <p>IVA Servicios (${cot.iva_servicios_pct ?? 19}% sobre Utilidad): <strong>${sym}${fmtMoney(ivaServ, cot.tipo_moneda)}</strong></p>
        <br/>` : esAIU(cot) ? `
        <p>Administración (${cot.aiu_admin_pct || 0}%): <strong>${sym}${fmtMoney(admin, cot.tipo_moneda)}</strong></p>
        <br/>
        <p>Imprevistos (${cot.aiu_imprev_pct || 0}%): <strong>${sym}${fmtMoney(imprev, cot.tipo_moneda)}</strong></p>
        <br/>
        <p>Utilidad (${cot.aiu_utilidad_pct || 0}%): <strong>${sym}${fmtMoney(utilidad, cot.tipo_moneda)}</strong></p>
        <br/>
        <p>IVA ${cot.pct_impuesto}% sobre Utilidad: <strong>${sym}${fmtMoney(impuesto, cot.tipo_moneda)}</strong></p>
        <br/>` : `
        <p>IVA ${cot.pct_impuesto}%: <strong>${sym}${fmtMoney(impuesto, cot.tipo_moneda)}</strong></p>
        <br/>`}
        <p style="font-size:18px;color:#1e1b4b;border-top:2px solid #1e1b4b;padding-top:8px;margin-top:4px">TOTAL GENERAL: <strong>${sym}${fmtMoney(total, cot.tipo_moneda)}</strong></p>
      </div>
      ${cot.observaciones ? `<div style="background:#f9fafb;padding:12px;border-radius:8px;margin-bottom:24px"><p style="color:#1e3a8a;font-size:11px;font-weight:700">OBSERVACIONES</p><p>${cot.observaciones}</p></div>` : ''}
      ${cot.situacion === 'Anulada' ? `<div style="text-align:center;margin:32px 0;padding:24px;border:6px solid #dc2626;border-radius:12px;background:rgba(220,38,38,0.05)"><p style="color:#dc2626;font-size:64px;font-weight:900;letter-spacing:8px;margin:0;text-shadow:2px 2px 0 rgba(220,38,38,0.2)">A N U L A D A</p></div>` : ''}
      <div style="display:flex;justify-content:space-around;margin-top:40px">
        <div style="text-align:center;width:200px"><div style="border-top:1px solid #000;padding-top:4px;font-size:11px">Elaborado por</div><p style="font-weight:700;font-size:11px">${cot.vendedor || cot.responsable}</p></div>
        <div style="text-align:center;width:200px"><div style="border-top:1px solid #000;padding-top:4px;font-size:11px">Aprobado por</div></div>
      </div>
      <script>window.onload=()=>window.print()<\/script></body></html>`
    const win = window.open('', '_blank', 'width=900,height=700')
    if (win) { win.document.write(html); win.document.close() }
  }

  const statusStyle = (s: string): React.CSSProperties => {
    const map: Record<string, React.CSSProperties> = {
      'Borrador': { background: 'transparent', color: '#9ca3af', border: '1px solid #9ca3af' },
      'En Construcción': { background: 'transparent', color: '#3b82f6', border: '1px solid #3b82f6' },
      'Anulada': { background: 'transparent', color: '#b45309', border: '1px solid #b45309', textDecoration: 'line-through' },
      'Enviada': { background: 'transparent', color: '#10b981', border: '1px solid #10b981' },
      'Aprobada': { background: 'transparent', color: '#059669', border: '1px solid #059669' },
      'Rechazada': { background: 'transparent', color: '#dc2626', border: '1px solid #dc2626' },
      'Vencida': { background: 'transparent', color: '#f59e0b', border: '1px solid #f59e0b' },
    }
    return map[s] || {}
  }

  const inputStyle: React.CSSProperties = { width: '100%', padding: '8px 12px', borderRadius: 8, background: '#ffffff', border: '1px solid #1e3a8a', color: '#1e3a8a', fontWeight: 600, fontSize: 13, outline: 'none' }
  const btnStyle: React.CSSProperties = { padding: '8px 16px', borderRadius: 8, border: 'none', cursor: 'pointer', fontSize: 13, fontWeight: 600 }
  const tabBtnStyle = (active: boolean): React.CSSProperties => ({ ...btnStyle, background: active ? '#1e3a8a' : 'rgba(255,255,255,0.15)', color: active ? '#ffffff' : '#0f172a', border: active ? '1px solid #3b82f6' : '1px solid rgba(255,255,255,0.2)' })
  const refOptions = (table: string) => (refData[table as keyof typeof refData] || []).filter(r => r.situacion).map(r => r.descripcion)

  const sendWhatsApp = (cot: Cotizacion) => {
    const contacto = allContactos.find(c => c.id === cot.contacto_id)
    const cliente = clientes.find(c => c.id === cot.cliente_id)
    const celular = contacto?.celular || cliente?.telefono || ''
    if (!celular) { alert('No se encontró número de celular del contacto o empresa'); return }
    const numero = celular.replace(/[^0-9]/g, '')
    const { subtotal, impuesto, total, admin, imprev, utilidad, cdBienes, cdServ, ivaBienes, ivaServ, mezclado } = calcTotals(cot)
    const sym = monedaSimbolo(cot.tipo_moneda)
    const items = cot.detalles.map(d => `  - ${d.descripcion}: ${fmtCant(d.cantidad)} x ${sym}${fmtMoney(d.precio_unitario, cot.tipo_moneda)} = ${sym}${fmtMoney(d.subtotal, cot.tipo_moneda)}`).join('\n')
    const mensaje = `Hola, le enviamos la cotización *${cot.codigo}*\n\n` +
      `*Empresa:* ${cot.cliente_nombre}\n` +
      `*Fecha:* ${fDate(cot.fecha_emision)}\n` +
      `*Condición de Pago:* ${cot.condicion_pago}\n` +
      `*Moneda:* ${cot.tipo_moneda}\n\n` +
      `*Detalle:*\n${items}\n\n` +
      `*Subtotal:* ${sym}${fmtMoney(subtotal, cot.tipo_moneda)}\n` +
      (mezclado
        ? `*IVA Bienes (${cot.pct_impuesto}%):* ${sym}${fmtMoney(ivaBienes, cot.tipo_moneda)}\n*Administración (${cot.aiu_admin_pct || 0}%):* ${sym}${fmtMoney(admin, cot.tipo_moneda)}\n*Imprevistos (${cot.aiu_imprev_pct || 0}%):* ${sym}${fmtMoney(imprev, cot.tipo_moneda)}\n*Utilidad (${cot.aiu_utilidad_pct || 0}%):* ${sym}${fmtMoney(utilidad, cot.tipo_moneda)}\n*IVA Servicios (${cot.iva_servicios_pct ?? 19}% sobre Utilidad):* ${sym}${fmtMoney(ivaServ, cot.tipo_moneda)}\n`
        : esAIU(cot)
        ? `*Administración (${cot.aiu_admin_pct || 0}%):* ${sym}${fmtMoney(admin, cot.tipo_moneda)}\n*Imprevistos (${cot.aiu_imprev_pct || 0}%):* ${sym}${fmtMoney(imprev, cot.tipo_moneda)}\n*Utilidad (${cot.aiu_utilidad_pct || 0}%):* ${sym}${fmtMoney(utilidad, cot.tipo_moneda)}\n*IVA ${cot.pct_impuesto}% sobre Utilidad:* ${sym}${fmtMoney(impuesto, cot.tipo_moneda)}\n`
        : `*IVA ${cot.pct_impuesto}%:* ${sym}${fmtMoney(impuesto, cot.tipo_moneda)}\n`) +
      `*TOTAL${(esAIU(cot) || cot.mezclado_activo) ? ' GENERAL' : ''}: ${sym}${fmtMoney(total, cot.tipo_moneda)}*\n\n` +
      (cot.observaciones ? `_${cot.observaciones}_\n\n` : '') +
      `Vendedor: ${cot.vendedor || cot.responsable}`
    window.open(`https://wa.me/${numero}?text=${encodeURIComponent(mensaje)}`, '_blank')
  }

  const contactosDelCliente = selected ? allContactos.filter(c => c.cliente_id === selected.cliente_id) : []
  const oposDelCliente = selected ? oportunidades.filter(o => o.cliente_id === selected.cliente_id) : []

  // ── EMAIL MODAL ──
  if (emailModal) {
    const cli = clientes.find(c => c.id === emailModal.cliente_id)
    const con = allContactos.find(c => c.id === emailModal.contacto_id)
    return (
      <div>
        <button onClick={() => setEmailModal(null)} style={{ ...btnStyle, background: '#000000', color: '#ffffff', border: '1px solid #333333', marginBottom: 16 }}>{t('btn.volver')}</button>
        <div style={{ background: '#ffffff', borderRadius: 16, padding: 24, border: '1px solid #1e3a8a', maxWidth: 500 }}>
          <h2 style={{ color: '#013978', fontSize: 18, fontWeight: 700, marginBottom: 16 }}>Enviar {emailModal.codigo} por Email</h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div>
              <label style={{ color: '#013978', fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>{t('lbl.para')} *</label>
              <input type="email" value={emailTo} onChange={e => setEmailTo(e.target.value)} placeholder={con?.email || cli?.email || 'correo@ejemplo.com'} required style={inputStyle} />
            </div>
            <div>
              <label style={{ color: '#013978', fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>{t('lbl.asunto')}</label>
              <input value={emailAsunto} onChange={e => setEmailAsunto(e.target.value)} placeholder={`Cotización ${emailModal.codigo}`} style={inputStyle} />
            </div>
            <div>
              <label style={{ color: '#013978', fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>{t('lbl.mensaje')}</label>
              <textarea value={emailMsg} onChange={e => setEmailMsg(e.target.value)} rows={4} placeholder="Mensaje adicional..." style={{ ...inputStyle, resize: 'vertical' }} />
            </div>
            <button onClick={handleSendEmail} disabled={sending || !emailTo}
              style={{ ...btnStyle, background: sending ? '#16a34a' : '#22c55e', color: '#ffffff', marginTop: 8 }}>
              {sending ? 'Enviando...' : 'Enviar Cotización'}
            </button>
          </div>
        </div>
      </div>
    )
  }

  // ── VIEW DETAIL ──
  if (viewDetail) {
    const { subtotal, impuesto, total, admin, imprev, utilidad, cdBienes, cdServ, ivaBienes, ivaServ, mezclado } = calcTotals(viewDetail)
    return (
      <div>
        <button onClick={() => { const back = searchParams.get("back"); if (back) { router.push(back); return } setViewDetail(null) }} style={{ ...btnStyle, background: "#000000", color: "#ffffff", border: "1px solid #333333", marginBottom: 16 }}>{t('btn.volver')}</button>
        <div style={{ background: '#ffffff', borderRadius: 16, padding: 24, border: '1px solid #1e3a8a' }}>
          {empresa && (
            <div style={{ marginBottom: 16, paddingBottom: 12, borderBottom: '1px solid rgba(255,255,255,0.15)' }}>
              <p style={{ color: '#013978', fontSize: 16, fontWeight: 800 }}>{empresa.nombre}</p>
              <p style={{ color: '#013978', fontSize: 12 }}>{empresa.direccion}{empresa.ciudad ? ', ' + empresa.ciudad : ''}</p>
              <p style={{ color: '#013978', fontSize: 12 }}>NIT: {empresa.nro_documento}</p>
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
            <div>
              <h2 style={{ color: '#013978', fontSize: 20, fontWeight: 700 }}>{viewDetail.codigo}</h2>
              <p style={{ color: '#013978', fontSize: 13 }}>{viewDetail.cliente_nombre}</p>
            </div>
            <span style={{ padding: '4px 14px', borderRadius: 20, fontSize: 12, fontWeight: 600, ...statusStyle(viewDetail.situacion) }}>{viewDetail.situacion}</span>
          </div>
          {(() => {
            const cli = clientes.find(c => c.id === viewDetail.cliente_id)
            return (
              <div style={{ background: '#ffffff', borderRadius: 10, padding: 14, marginBottom: 16, border: '1px solid #1e3a8a' }}>
                <p style={{ color: '#013978', fontSize: 11, fontWeight: 700, marginBottom: 10, letterSpacing: 0.5 }}>DATOS DEL CLIENTE</p>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 14 }}>
                  {[
                    { l: t('lbl.empresa'), v: viewDetail.cliente_nombre },
                    { l: t('lbl.tipoIdentificacion'), v: cli?.tipo_identificacion },
                    { l: t('lbl.nroDocumento'), v: cli?.nro_documento },
                    { l: t('lbl.direccion'), v: cli?.direccion },
                    { l: t('lbl.ciudad'), v: cli?.ciudad },
                    { l: t('lbl.pais'), v: cli?.pais },
                    { l: t('lbl.contacto'), v: viewDetail.contacto_nombre },
                  ].map(f => (
                    <div key={f.l}><p style={{ color: '#013978', fontSize: 16, fontWeight: 900 }}>{f.l}</p><p style={{ color: '#013978', fontSize: 13 }}>{f.v || '—'}</p></div>
                  ))}
                </div>
              </div>
            )
          })()}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 16, marginBottom: 20 }}>
            {[
              { l: t('lbl.fechaEmision'), v: fDate(viewDetail.fecha_emision) }, { l: t('lbl.fechaVencimiento'), v: fDate(viewDetail.fecha_vencimiento) },
              { l: t('lbl.condicionPago'), v: viewDetail.condicion_pago },
              { l: t('lbl.vendedor'), v: viewDetail.vendedor },
              { l: t('lbl.oportunidad'), v: viewDetail.oportunidad_nombre },
            ].map(f => (
              <div key={f.l}><p style={{ color: '#013978', fontSize: 16, fontWeight: 900 }}>{f.l}</p><p style={{ color: '#013978', fontSize: 13 }}>{f.v || '—'}</p></div>
            ))}
          </div>

          {/* Detalles table */}
          <div style={{ borderRadius: 10, border: '1px solid #1e3a8a', overflow: 'hidden', marginBottom: 16 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr>
                {[t('lbl.codigo'), t('lbl.descripcion'), idioma === 'en' ? 'Qty.' : 'Cant.', t('lbl.unidadMedida'), idioma === 'en' ? 'Unit Price' : 'Precio Unit.', idioma === 'en' ? 'Disc.%' : 'Desc.%', t('lbl.subtotal')].map(h => (
                  <th key={h} style={{ padding: '10px 12px', background: '#1e3a8a', color: '#fff', fontSize: 11, textAlign: 'left' }}>{h}</th>
                ))}
              </tr></thead>
              <tbody>
                {viewDetail.detalles.filter(d => d.producto_id || d.tipo_fiscal === 'servicio').map((d, i) => (
                  <tr key={d.id} style={{ background: i % 2 === 0 ? 'rgba(255,255,255,0.03)' : 'transparent' }}>
                    <td style={{ padding: '8px 12px', borderBottom: '1px solid #e2e8f0', color: '#013978', fontSize: 12, fontFamily: 'monospace' }}>{d.tipo_fiscal === 'servicio' && !d.producto_id ? 'SERVICIO' : d.codigo_producto}</td>
                    <td style={{ padding: '8px 12px', borderBottom: '1px solid #e2e8f0', color: '#013978', fontSize: 12 }}>{d.descripcion}{viewDetail.mezclado_activo && d.tipo_fiscal === 'servicio' ? ' (Servicio)' : ''}</td>
                    <td style={{ padding: '8px 12px', borderBottom: '1px solid #e2e8f0', color: '#013978', fontSize: 12, textAlign: 'center' }}>{fmtCant(d.cantidad)}</td>
                    <td style={{ padding: '8px 12px', borderBottom: '1px solid #e2e8f0', color: '#013978', fontSize: 12, textAlign: 'center' }}>{d.unidad_medida}</td>
                    <td style={{ padding: '8px 12px', borderBottom: '1px solid #e2e8f0', color: '#013978', fontSize: 12, textAlign: 'right' }}>{monedaSimbolo(viewDetail.tipo_moneda)}{fmtMoney(d.precio_unitario, viewDetail.tipo_moneda)}</td>
                    <td style={{ padding: '8px 12px', borderBottom: '1px solid #e2e8f0', color: '#013978', fontSize: 12, textAlign: 'center' }}>{d.descuento_pct}%</td>
                    <td style={{ padding: '8px 12px', borderBottom: '1px solid #e2e8f0', color: '#013978', fontSize: 12, textAlign: 'right', fontWeight: 600 }}>{monedaSimbolo(viewDetail.tipo_moneda)}{fmtMoney(d.subtotal, viewDetail.tipo_moneda)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div style={{ textAlign: 'right', marginBottom: 16 }}>
            <p style={{ color: '#000000', fontSize: 18 }}>Subtotal: <span style={{ color: '#000000', fontWeight: 700 }}>{monedaSimbolo(viewDetail.tipo_moneda)}{fmtMoney(subtotal, viewDetail.tipo_moneda)}</span></p>
            <div style={{ height: 12 }} />
            {viewDetail.mezclado_activo ? (<>
              <p style={{ color: '#013978', fontSize: 15 }}>Costo Directo Bienes: <span style={{ color: '#013978', fontWeight: 600 }}>{monedaSimbolo(viewDetail.tipo_moneda)}{fmtMoney(cdBienes, viewDetail.tipo_moneda)}</span></p>
              <div style={{ height: 8 }} />
              <p style={{ color: '#013978', fontSize: 15 }}>IVA Bienes {viewDetail.pct_impuesto}%: <span style={{ color: '#013978', fontWeight: 600 }}>{monedaSimbolo(viewDetail.tipo_moneda)}{fmtMoney(ivaBienes, viewDetail.tipo_moneda)}</span></p>
              <div style={{ height: 12 }} />
              <p style={{ color: '#013978', fontSize: 15 }}>Costo Directo Servicios: <span style={{ color: '#013978', fontWeight: 600 }}>{monedaSimbolo(viewDetail.tipo_moneda)}{fmtMoney(cdServ, viewDetail.tipo_moneda)}</span></p>
              <div style={{ height: 8 }} />
              <p style={{ color: '#013978', fontSize: 15 }}>Administración ({viewDetail.aiu_admin_pct || 0}%): <span style={{ color: '#013978', fontWeight: 600 }}>{monedaSimbolo(viewDetail.tipo_moneda)}{fmtMoney(admin, viewDetail.tipo_moneda)}</span></p>
              <div style={{ height: 8 }} />
              <p style={{ color: '#013978', fontSize: 15 }}>Imprevistos ({viewDetail.aiu_imprev_pct || 0}%): <span style={{ color: '#013978', fontWeight: 600 }}>{monedaSimbolo(viewDetail.tipo_moneda)}{fmtMoney(imprev, viewDetail.tipo_moneda)}</span></p>
              <div style={{ height: 8 }} />
              <p style={{ color: '#013978', fontSize: 15 }}>Utilidad ({viewDetail.aiu_utilidad_pct || 0}%): <span style={{ color: '#013978', fontWeight: 600 }}>{monedaSimbolo(viewDetail.tipo_moneda)}{fmtMoney(utilidad, viewDetail.tipo_moneda)}</span></p>
              <div style={{ height: 8 }} />
              <p style={{ color: '#013978', fontSize: 15 }}>IVA servicios {viewDetail.iva_servicios_pct ?? 19}% sobre Utilidad: <span style={{ color: '#013978', fontWeight: 600 }}>{monedaSimbolo(viewDetail.tipo_moneda)}{fmtMoney(ivaServ, viewDetail.tipo_moneda)}</span></p>
            </>) : esAIU(viewDetail) ? (<>
              <p style={{ color: '#013978', fontSize: 15 }}>Administración ({viewDetail.aiu_admin_pct || 0}%): <span style={{ color: '#013978', fontWeight: 600 }}>{monedaSimbolo(viewDetail.tipo_moneda)}{fmtMoney(admin, viewDetail.tipo_moneda)}</span></p>
              <div style={{ height: 12 }} />
              <p style={{ color: '#013978', fontSize: 15 }}>Imprevistos ({viewDetail.aiu_imprev_pct || 0}%): <span style={{ color: '#013978', fontWeight: 600 }}>{monedaSimbolo(viewDetail.tipo_moneda)}{fmtMoney(imprev, viewDetail.tipo_moneda)}</span></p>
              <div style={{ height: 12 }} />
              <p style={{ color: '#013978', fontSize: 15 }}>Utilidad ({viewDetail.aiu_utilidad_pct || 0}%): <span style={{ color: '#013978', fontWeight: 600 }}>{monedaSimbolo(viewDetail.tipo_moneda)}{fmtMoney(utilidad, viewDetail.tipo_moneda)}</span></p>
              <div style={{ height: 12 }} />
              <p style={{ color: '#013978', fontSize: 15 }}>IVA {viewDetail.pct_impuesto}% sobre Utilidad:<span style={{ color: '#013978', fontWeight: 600 }}>{monedaSimbolo(viewDetail.tipo_moneda)}{fmtMoney(impuesto, viewDetail.tipo_moneda)}</span></p>
            </>) : (
              <p style={{ color: '#013978', fontSize: 15 }}>IVA {viewDetail.pct_impuesto}%:<span style={{ color: '#013978', fontWeight: 600 }}>{monedaSimbolo(viewDetail.tipo_moneda)}{fmtMoney(impuesto, viewDetail.tipo_moneda)}</span></p>
            )}
            <div style={{ height: 12 }} />
            <p style={{ color: '#000000', fontSize: 18, fontWeight: 800, borderTop: '2px solid rgba(0,0,0,0.15)', paddingTop: 8 }}>TOTAL GENERAL: {monedaSimbolo(viewDetail.tipo_moneda)}{fmtMoney(total, viewDetail.tipo_moneda)}</p>
          </div>

          {viewDetail.observaciones && <p style={{ color: '#013978', fontSize: 13, marginBottom: 16 }}>Observaciones: {viewDetail.observaciones}</p>}

          <div style={{ display: 'flex', gap: 8 }}>
            <button onClick={() => generatePDF(viewDetail)} style={{ ...btnStyle, background: '#b91c1c', color: '#ffffff', border: '1px solid #dc2626' }}>PDF</button>
            <button onClick={() => { setEmailTo(''); setEmailAsunto(''); setEmailMsg(''); setEmailModal(viewDetail) }} style={{ ...btnStyle, background: '#1e3a8a', color: '#ffffff', border: '1px solid #3b82f6' }}>{t('btn.enviarEmail')}</button>
            <button onClick={() => sendWhatsApp(viewDetail)} style={{ ...btnStyle, background: '#25d366', color: '#ffffff', border: '1px solid #22c55e' }}>WhatsApp</button>
            <div style={{ marginTop: 16, padding: '12px 16px', background: '#eef2ff', borderRadius: 12, border: '1px solid #1e3a8a' }}>
              <p style={{ color: '#000000', fontSize: 13, fontWeight: 800, marginBottom: 2 }}>👤 Creado por</p>
              <p style={{ color: '#000000', fontSize: 24, fontWeight: 900 }}>
                {viewDetail.creado_por || '—'}{viewDetail.creado_por_usuario ? ` (${viewDetail.creado_por_usuario})` : ''}{viewDetail.creado_en ? ` · ${viewDetail.creado_en}` : ''}
              </p>
            </div>
            {permisos.editar && !['Aprobada', 'Rechazada'].includes(viewDetail.situacion) && (
              <button onClick={() => { setSelected(viewDetail); setIsForm(true); setViewDetail(null) }} style={{ ...btnStyle, background: '#2563eb', color: '#ffffff', border: '1px solid #3b82f6' }}>{t('btn.editar')}</button>
            )}
          </div>
          <SeguimientoPanel
            seguimientos={viewDetail.seguimientos || []}
            usuario={`${currentUser?.nombre} ${currentUser?.apellido}`}
            situacionActual={viewDetail.situacion}
            situacionOpciones={refData.situacion_cotizacion.filter(r => r.situacion).map(r => r.descripcion)}
            onAdd={(seg: Seguimiento) => {
              const updated = { ...viewDetail, situacion: seg.situacion, seguimientos: [...(viewDetail.seguimientos || []), seg] }
              updateCotizacion(viewDetail.id, updated)
              setViewDetail(updated)
            }}
          />
          <DocumentosPanel modulo="cotizaciones" registroId={viewDetail.id} />
        </div>
      </div>
    )
  }

  // ── FORM ──
  if (isForm && selected) {
    const { subtotal, impuesto, total, admin, imprev, utilidad, cdBienes, cdServ, ivaBienes, ivaServ, mezclado } = calcTotals(selected)
    return (
      <div>
        <button onClick={() => { setIsForm(false); setSelected(null); setVerLectura(false) }} style={{ ...btnStyle, background: '#000000', color: '#ffffff', border: '1px solid #333333', marginBottom: 16 }}>{t('btn.volver')}</button>
        <form onSubmit={handleSave} style={{ background: '#ffffff', borderRadius: 16, padding: 24, border: '1px solid #1e3a8a' }}>
          <h2 style={{ color: '#013978', fontSize: 18, fontWeight: 700, marginBottom: 20, textAlign: 'center' }}>{verLectura ? 'Ver Cotización' : `${selected.id ? t('fmt.editarCotizacion') : t('fmt.nuevaCotizacion')} Nro ${selected.codigo}`}</h2>

          <fieldset disabled={verLectura} style={{ border: 'none', padding: 0, margin: 0, minInlineSize: 'auto' }}>
          {/* Header fields */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 16, marginBottom: 20 }}>
            <div>
              <label style={{ color: '#013978', fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>{t('lbl.codigo')}</label>
              {verLectura ? <div className="ver-box">{selected.codigo || '—'}</div> : <input value={selected.codigo} readOnly style={{ ...inputStyle, opacity: 0.5 }} />}
            </div>
            <div style={{ gridColumn: 'span 3' }}>
              <label style={{ color: '#013978', fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>{t('lbl.empresa')} *</label>
              {verLectura ? <div className="ver-box">{selected.cliente_nombre || '—'}</div> : <select value={selected.cliente_id} onChange={e => {
                const cli = clientes.find(c => c.id === e.target.value)
                setSelected({ ...selected, cliente_id: e.target.value, cliente_nombre: cli?.razon_social || '', contacto_id: '', contacto_nombre: '', oportunidad_id: '', oportunidad_nombre: '' })
              }} required style={inputStyle}>
                <option value="">Seleccionar empresa...</option>
                {clientes.map(c => <option key={c.id} value={c.id}>{c.razon_social}</option>)}
              </select>}
            </div>
            {selected.cliente_id && (() => {
              const cli =
                allClientes.find(c => c.id === selected.cliente_id) ||
                allClientes.find(c => c.razon_social === selected.cliente_nombre)
              return (
                <div style={{ gridColumn: 'span 3', background: 'rgba(59,130,246,0.08)', border: '1px solid rgba(59,130,246,0.25)', borderRadius: 10, padding: 12 }}>
                  <p style={{ color: '#013978', fontSize: 11, fontWeight: 700, marginBottom: 8, letterSpacing: 0.5 }}>DATOS DEL CLIENTE</p>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr 1fr', gap: 12 }}>
                    {[
                      { l: 'Tipo ID', v: cli?.tipo_identificacion },
                      { l: 'Nro Documento', v: cli?.nro_documento },
                      { l: 'Dirección', v: cli?.direccion },
                      { l: 'Ciudad', v: cli?.ciudad },
                      { l: 'País', v: cli?.pais },
                    ].map(f => (
                      <div key={f.l}>
                        <p style={{ color: '#013978', fontSize: 10 }}>{f.l}</p>
                        <p style={{ color: '#013978', fontSize: 12, fontWeight: 600 }}>{f.v || '—'}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )
            })()}
            <div>
              <label style={{ color: '#013978', fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>{t('lbl.contacto')}</label>
              {verLectura ? <div className="ver-box">{selected.contacto_nombre || '—'}</div> : <select value={selected.contacto_id} onChange={e => {
                const con = contactosDelCliente.find(c => c.id === e.target.value)
                setSelected({ ...selected, contacto_id: e.target.value, contacto_nombre: con ? `${con.nombre} ${con.apellido}` : '' })
              }} style={inputStyle}>
                <option value="">{t("campo.seleccionar")}</option>
                {contactosDelCliente.map(c => <option key={c.id} value={c.id}>{c.nombre} {c.apellido}</option>)}
              </select>}
            </div>
            <div>
              <label style={{ color: '#013978', fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>{idioma === 'en' ? 'Quotation Type' : 'Tipo de Cotización'} *</label>
              {verLectura ? <div className="ver-box">{selected.categoria || '—'}</div> : selected.pais === 'Colombia' ? (
                <select value={selected.categoria || ''} onChange={e => {
                  const val = e.target.value
                  setSelected({ ...selected, categoria: val, mezclado_activo: val === 'Mezclada', aiu_activo: val === 'Servicio' || val === 'Construcción' })
                }} required style={inputStyle}>
                  <option value="">Seleccione...</option>
                  <option value="Construcción">Construcción</option>
                  <option value="Servicio">Servicio</option>
                  <option value="Mezclada">Mezclada</option>
                  {selected.categoria && !['Construcción', 'Servicio', 'Mezclada'].includes(selected.categoria) && <option value={selected.categoria}>{selected.categoria}</option>}
                </select>
              ) : <select value={selected.categoria || ''} onChange={e => setSelected({ ...selected, categoria: e.target.value })} required style={inputStyle}>
                <option value="">Seleccione...</option>
                {refOptions('categoria_productos').map(o => <option key={o} value={o}>{o}</option>)}
              </select>}
            </div>
            <div>
              <label style={{ color: '#013978', fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>{t('lbl.fechaRegistro')}</label>
              {verLectura ? <div className="ver-box">{fDate(selected.fecha_registro || today) || '—'}</div> : <input value={fDate(selected.fecha_registro || today)} readOnly style={{ ...inputStyle, opacity: 0.5, cursor: 'not-allowed' }} />}
            </div>
            <div>
              <label style={{ color: '#013978', fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>{t('lbl.fechaEmision')}</label>
              {verLectura ? <div className="ver-box">{fDate(selected.fecha_emision) || '—'}</div> : <input type="date" value={selected.fecha_emision} onChange={e => setSelected({ ...selected, fecha_emision: e.target.value })} style={inputStyle} />}
            </div>
            <div>
              <label style={{ color: '#013978', fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>{t('lbl.fechaVencimiento')}</label>
              {verLectura ? <div className="ver-box">{fDate(selected.fecha_vencimiento) || '—'}</div> : <input type="date" value={selected.fecha_vencimiento} onChange={e => setSelected({ ...selected, fecha_vencimiento: e.target.value })} style={inputStyle} />}
            </div>
            <div>
              <label style={{ color: '#013978', fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>{t('lbl.oportunidad')}</label>
              {verLectura ? <div className="ver-box">{selected.oportunidad_nombre || '—'}</div> : <select value={selected.oportunidad_id} onChange={e => {
                const opo = oportunidades.find(o => o.id === e.target.value)
                setSelected({ ...selected, oportunidad_id: e.target.value, oportunidad_nombre: opo?.proyecto || '' })
              }} style={inputStyle}>
                <option value="">Ninguna</option>
                {(oposDelCliente.length > 0 ? oposDelCliente : oportunidades).map(o => <option key={o.id} value={o.id}>{o.proyecto}</option>)}
              </select>}
            </div>
            <div>
              <label style={{ color: '#013978', fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>{t('lbl.condicionPagoCorta')}</label>
              {verLectura ? <div className="ver-box">{selected.condicion_pago || '—'}</div> : <select value={selected.condicion_pago} onChange={e => setSelected({ ...selected, condicion_pago: e.target.value })} style={inputStyle}>
                {refOptions('condiciones_pago').map(o => <option key={o} value={o}>{o}</option>)}
              </select>}
            </div>
            <div>
              <label style={{ color: '#013978', fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>{t('lbl.moneda')}</label>
              {verLectura ? <div className="ver-box">{selected.tipo_moneda || '—'}</div> : <select value={selected.tipo_moneda} onChange={e => setSelected({ ...selected, tipo_moneda: e.target.value })} style={inputStyle}>
                {refOptions('tipo_moneda').map(o => <option key={o} value={o}>{o}</option>)}
              </select>}
            </div>
            <div>
              <label style={{ color: '#013978', fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>% IVA</label>
              {verLectura ? <div className="ver-box">{selected.pct_impuesto || '—'}</div> : <input type="number" step="0.01" min="0" value={selected.pct_impuesto} onChange={e => setSelected({ ...selected, pct_impuesto: parseFloat(e.target.value) || 0 })} style={inputStyle} />}
            </div>
            <div>
              <label style={{ color: '#013978', fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>{t('lbl.vendedor')}</label>
              {verLectura ? <div className="ver-box">{selected.vendedor || '—'}</div> : <select value={selected.vendedor} onChange={e => setSelected({ ...selected, vendedor: e.target.value })} style={inputStyle}>
                <option value="">{t("campo.seleccionar")}</option>
                {vendedores.map(v => <option key={v.id} value={`${v.nombre} ${v.apellido}`}>{v.codigo} - {v.nombre} {v.apellido}</option>)}
              </select>}
            </div>
            <div>
              <label style={{ color: '#013978', fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>{t('lbl.situacion')}</label>
              {verLectura ? <div className="ver-box">{selected.situacion || '—'}</div> : <select value={selected.situacion} onChange={e => setSelected({ ...selected, situacion: e.target.value })} style={inputStyle}>
                {refOptions('situacion_cotizacion').map(o => <option key={o} value={o}>{o}</option>)}
              </select>}
            </div>
            {/* País: bloqueado para usuarios de un país (el servidor lo sella); editable para GLOBAL */}
            <div>
              <label style={{ color: '#013978', fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>{idioma === 'en' ? 'Country' : 'País'}{usuarioGlobal && !verLectura && <span style={{ color: '#dc2626' }}> *</span>}</label>
              {verLectura ? (
                <div className="ver-box">{etiquetaPais(selected.pais)}</div>
              ) : usuarioGlobal ? (
                <select value={selected.pais || ''} onChange={e => setSelected({ ...selected, pais: e.target.value })} style={inputStyle}>
                  {PAISES_ACTIVOS.map(p => <option key={p.codigo} value={p.codigo}>{p.bandera} {p.nombre}</option>)}
                </select>
              ) : (
                <div style={{ ...inputStyle, background: '#f1f5f9', color: '#64748b' }}>{etiquetaPais(selected.pais)}</div>
              )}
            </div>
            {/* Modelo MEZCLADO — SOLO Colombia (se elige "Mezclada" en Tipo de Cotización) */}
            {selected.pais === 'Colombia' && selected.mezclado_activo && !verLectura && (
              <div style={{ gridColumn: 'span 3', background: '#fff7ed', border: '1px solid #fdba74', borderRadius: 10, padding: '10px 12px', display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
                <span style={{ color: '#9a3412', fontSize: 13, fontWeight: 800 }}>🇨🇴 Cotización mezclada — marca Bien / Servicio en cada renglón</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ color: '#013978', fontSize: 12, fontWeight: 600 }}>% IVA servicios (sobre utilidad)</span>
                  <input type="number" step="0.01" min="0" value={selected.iva_servicios_pct ?? 19} onChange={e => setSelected({ ...selected, iva_servicios_pct: parseFloat(e.target.value) || 0 })} style={{ ...inputStyle, width: 80, padding: '4px 6px', textAlign: 'center' }} />
                </div>
                <span style={{ color: '#9a3412', fontSize: 11 }}>Los bienes usan el “% IVA” de arriba (pon 0% si es Zona Franca).</span>
              </div>
            )}
            {verLectura && selected.mezclado_activo && (
              <div style={{ gridColumn: 'span 3', color: '#9a3412', fontSize: 12, fontWeight: 700 }}>🇨🇴 Cotización mezclada (Bien / Servicio)</div>
            )}
          </div>

          {/* Buscar y agregar producto */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <h3 style={{ color: '#013978', fontSize: 14, fontWeight: 600, margin: 0 }}>{selected.mezclado_activo ? 'Detalle (Bienes y Servicios)' : (idioma === 'en' ? 'Product Detail' : 'Detalle de Productos')}</h3>
            <div style={{ display: 'flex', gap: 8 }}>
              {selected.mezclado_activo && (
                <button type="button" onClick={() => setSelected({ ...selected, detalles: [...selected.detalles, { id: crypto.randomUUID(), producto_id: '', codigo_producto: 'SERVICIO', descripcion: '', cantidad: 1, precio_unitario: 0, unidad_medida: 'Global', descuento_pct: 0, subtotal: 0, tipo_fiscal: 'servicio' }] })}
                  style={{ padding: '8px 18px', borderRadius: 8, background: '#b45309', color: '#ffffff', border: '1px solid #f59e0b', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>
                  + Agregar Servicio
                </button>
              )}
              <button type="button" onClick={() => { setShowProductos(!showProductos); setSearchProd('') }}
                style={{ padding: '8px 18px', borderRadius: 8, background: showProductos ? '#dc2626' : '#1e3a8a', color: '#ffffff', border: showProductos ? '1px solid #ef4444' : '1px solid #3b82f6', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>
                {showProductos ? '✕ Cerrar' : (selected.mezclado_activo ? '+ Agregar Bien (producto)' : '+ Agregar Productos')}
              </button>
            </div>
          </div>
          {showProductos && (
            <div style={{ marginBottom: 12 }}>
              {!selected.categoria ? (
                <div style={{ padding: '12px 14px', background: '#fff7ed', border: '1px solid #fdba74', borderRadius: 8, color: '#9a3412', fontSize: 13, fontWeight: 600 }}>
                  ⚠️ Primero selecciona el <b>Tipo de Cotización</b> en el encabezado para ver sus productos.
                </div>
              ) : (
              <>
              <input value={searchProd} onChange={e => setSearchProd(e.target.value)} placeholder="Buscar producto por código o descripción..." style={{ ...inputStyle, maxWidth: 500, marginBottom: 8 }} autoFocus />
              <div style={{ background: '#ffffff', border: '1px solid rgba(255,255,255,0.2)', borderRadius: 8, maxHeight: 220, overflow: 'auto' }}>
                {productos.filter(p => p.situacion === 'Activo').filter(p => (selected.categoria === 'Servicio' || selected.categoria === 'Mezclada') ? true : p.categoria === selected.categoria).filter(p => !searchProd || p.descripcion.toLowerCase().includes(searchProd.toLowerCase()) || p.codigo.toLowerCase().includes(searchProd.toLowerCase())).slice(0, 20).map(p => {
                  const yaAgregado = selected.detalles.some(d => d.producto_id === p.id)
                  return (
                  <div key={p.id} onClick={() => {
                    if (!selected || yaAgregado) return
                    const nuevo = recalcDetalle({ id: crypto.randomUUID(), producto_id: p.id, codigo_producto: p.codigo, descripcion: p.descripcion, cantidad: 1, precio_unitario: p.precio_unitario, unidad_medida: p.unidad_medida, descuento_pct: 0, subtotal: 0 })
                    const detalles = selected.detalles.filter(d => d.producto_id || d.tipo_fiscal === 'servicio')
                    setSelected({ ...selected, detalles: [...detalles, nuevo] })
                    // Cerrar el listado de productos y limpiar la búsqueda al seleccionar
                    setShowProductos(false)
                    setSearchProd('')
                  }} style={{ padding: '10px 14px', cursor: yaAgregado ? 'not-allowed' : 'pointer', opacity: yaAgregado ? 0.45 : 1, fontSize: 12, color: '#013978', borderBottom: '1px solid rgba(255,255,255,0.08)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', transition: 'background 0.15s' }}
                    onMouseEnter={e => { if (!yaAgregado) e.currentTarget.style.background = 'rgba(59,130,246,0.15)' }}
                    onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}>
                    <span><span style={{ color: '#013978', fontFamily: 'monospace', marginRight: 8 }}>{p.codigo}</span>{p.descripcion}</span>
                    {yaAgregado
                      ? <span style={{ color: '#16a34a', fontWeight: 700, whiteSpace: 'nowrap', marginLeft: 12 }}>✓ Agregado</span>
                      : <span style={{ color: '#013978', fontWeight: 600, whiteSpace: 'nowrap', marginLeft: 12 }}>{monedaSimbolo(selected.tipo_moneda)}{fmtMoney(p.precio_unitario, selected.tipo_moneda)}</span>}
                  </div>
                  )
                })}
                {productos.filter(p => p.situacion === 'Activo').filter(p => (selected.categoria === 'Servicio' || selected.categoria === 'Mezclada') ? true : p.categoria === selected.categoria).filter(p => !searchProd || p.descripcion.toLowerCase().includes(searchProd.toLowerCase()) || p.codigo.toLowerCase().includes(searchProd.toLowerCase())).length === 0 && (
                  <div style={{ padding: '16px 14px', color: '#013978', fontSize: 12, textAlign: 'center' }}>No se encontraron productos en la categoría «{selected.categoria}»</div>
                )}
              </div>
              </>
              )}
            </div>
          )}

          {/* Tabla de items */}
          {selected.detalles.filter(d => d.producto_id || d.tipo_fiscal === 'servicio').length > 0 && (
            <div style={{ borderRadius: 10, border: '1px solid #1e3a8a', overflow: 'hidden', marginBottom: 12 }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead><tr>
                  {[t('lbl.codigo'), t('lbl.descripcion'), ...(selected.mezclado_activo ? ['Tipo'] : []), idioma === 'en' ? 'Qty.' : 'Cant.', t('lbl.unidadMedida'), idioma === 'en' ? 'Unit Price' : 'Precio Unit.', idioma === 'en' ? 'Disc.%' : 'Desc.%', t('lbl.subtotal'), ''].map((h, hi) => (
                    <th key={`${h}-${hi}`} style={{ padding: '8px 10px', background: '#1e3a8a', color: '#fff', fontSize: 11, textAlign: 'left' }}>{h}</th>
                  ))}
                </tr></thead>
                <tbody>
                  {selected.detalles.filter(d => d.producto_id || d.tipo_fiscal === 'servicio').map((d, idx) => {
                    const realIdx = selected.detalles.findIndex(x => x.id === d.id)
                    return (
                      <tr key={d.id} style={{ background: idx % 2 === 0 ? 'rgba(255,255,255,0.03)' : 'transparent' }}>
                        <td style={{ padding: '6px 8px', borderBottom: '1px solid #e2e8f0', color: '#013978', fontSize: 12, fontFamily: 'monospace', width: 100 }}>{d.tipo_fiscal === 'servicio' && !d.producto_id ? 'SERVICIO' : d.codigo_producto}</td>
                        <td style={{ padding: '6px 8px', borderBottom: '1px solid #e2e8f0', color: '#013978', fontSize: 12 }}>
                          {d.tipo_fiscal === 'servicio' && !d.producto_id
                            ? <textarea value={d.descripcion} onChange={e => updateDetalle(realIdx, 'descripcion', e.target.value)} placeholder="Describa el servicio…" rows={2} style={{ ...inputStyle, fontSize: 12, padding: '4px 6px', resize: 'vertical', minWidth: 220 }} />
                            : d.descripcion}
                        </td>
                        {selected.mezclado_activo && (
                          <td style={{ padding: '6px 8px', borderBottom: '1px solid #e2e8f0', width: 110 }}>
                            <select value={d.tipo_fiscal || 'bien'} onChange={e => updateDetalle(realIdx, 'tipo_fiscal', e.target.value)} style={{ ...inputStyle, fontSize: 12, padding: '4px 6px' }}>
                              <option value="bien">Bien (IVA)</option>
                              <option value="servicio">Servicio</option>
                            </select>
                          </td>
                        )}
                        <td style={{ padding: '6px 8px', borderBottom: '1px solid #e2e8f0', width: 80 }}>
                          <NumInput value={d.cantidad} onChange={n => updateDetalle(realIdx, 'cantidad', n)} placeholder="0" align="center" style={{ ...inputStyle, fontSize: 12, padding: '4px 6px' }} />
                        </td>
                        <td style={{ padding: '6px 8px', borderBottom: '1px solid #e2e8f0', width: 120 }}>
                          <select value={d.unidad_medida || ''} onChange={e => updateDetalle(realIdx, 'unidad_medida', e.target.value)} style={{ ...inputStyle, fontSize: 12, padding: '4px 6px' }}>
                            {d.unidad_medida && !refOptions('unidad_medida').includes(d.unidad_medida) && <option value={d.unidad_medida}>{d.unidad_medida}</option>}
                            {refOptions('unidad_medida').map(o => <option key={o} value={o}>{o}</option>)}
                          </select>
                        </td>
                        <td style={{ padding: '6px 8px', borderBottom: '1px solid #e2e8f0', width: 150 }}>
                          <NumInput value={d.precio_unitario} onChange={n => updateDetalle(realIdx, 'precio_unitario', n)} placeholder="0" align="right" style={{ ...inputStyle, fontSize: 12, padding: '4px 6px' }} />
                        </td>
                        <td style={{ padding: '6px 8px', borderBottom: '1px solid #e2e8f0', width: 70 }}>
                          <input type="number" step="0.1" min="0" max="100" value={d.descuento_pct || ''} onChange={e => updateDetalle(realIdx, 'descuento_pct', parseFloat(e.target.value) || 0)} placeholder="0" style={{ ...inputStyle, fontSize: 12, padding: '4px 6px', textAlign: 'center' }} />
                        </td>
                        <td style={{ padding: '6px 8px', borderBottom: '1px solid #e2e8f0', color: '#013978', fontSize: 12, fontWeight: 600, textAlign: 'right', width: 110 }}>{monedaSimbolo(selected.tipo_moneda)}{fmtMoney(d.subtotal, selected.tipo_moneda)}</td>
                        <td style={{ padding: '6px 8px', borderBottom: '1px solid #e2e8f0', width: 40 }}>
                          <button type="button" onClick={() => removeDetalle(realIdx)} style={{ background: 'none', border: 'none', color: '#fca5a5', cursor: 'pointer', fontSize: 16 }}>×</button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Totals */}
          <div style={{ textAlign: 'right', marginBottom: 16 }}>
            <p style={{ color: '#000000', fontSize: 18 }}>Subtotal: <span style={{ color: '#000000', fontWeight: 700 }}>{monedaSimbolo(selected.tipo_moneda)}{fmtMoney(subtotal, selected.tipo_moneda)}</span></p>
            {selected.mezclado_activo ? (
              <>
                <p style={{ color: '#013978', fontSize: 14, marginTop: 6 }}>Costo Directo Bienes: <span style={{ fontWeight: 700 }}>{monedaSimbolo(selected.tipo_moneda)}{fmtMoney(cdBienes, selected.tipo_moneda)}</span></p>
                <p style={{ color: '#013978', fontSize: 14 }}>IVA Bienes {selected.pct_impuesto}%: <span style={{ fontWeight: 700 }}>{monedaSimbolo(selected.tipo_moneda)}{fmtMoney(ivaBienes, selected.tipo_moneda)}</span></p>
                <p style={{ color: '#013978', fontSize: 14, marginTop: 8 }}>Costo Directo Servicios: <span style={{ fontWeight: 700 }}>{monedaSimbolo(selected.tipo_moneda)}{fmtMoney(cdServ, selected.tipo_moneda)}</span></p>
                <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 8, marginTop: 6 }}>
                  <span style={{ color: '#013978', fontSize: 15 }}>Administración (servicios)</span>
                  <input type="number" step="0.01" min="0" value={selected.aiu_admin_pct || ''} onChange={e => setSelected({ ...selected, aiu_admin_pct: parseFloat(e.target.value) || 0 })} placeholder="0" style={{ ...inputStyle, width: 70, padding: '4px 6px', textAlign: 'center', fontSize: 13 }} />
                  <span style={{ color: '#013978', fontSize: 15 }}>%</span>
                  <span style={{ color: '#013978', fontSize: 15, fontWeight: 600, minWidth: 130, textAlign: 'right' }}>{monedaSimbolo(selected.tipo_moneda)}{fmtMoney(admin, selected.tipo_moneda)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 8, marginTop: 6 }}>
                  <span style={{ color: '#013978', fontSize: 15 }}>Imprevistos (servicios)</span>
                  <input type="number" step="0.01" min="0" value={selected.aiu_imprev_pct || ''} onChange={e => setSelected({ ...selected, aiu_imprev_pct: parseFloat(e.target.value) || 0 })} placeholder="0" style={{ ...inputStyle, width: 70, padding: '4px 6px', textAlign: 'center', fontSize: 13 }} />
                  <span style={{ color: '#013978', fontSize: 15 }}>%</span>
                  <span style={{ color: '#013978', fontSize: 15, fontWeight: 600, minWidth: 130, textAlign: 'right' }}>{monedaSimbolo(selected.tipo_moneda)}{fmtMoney(imprev, selected.tipo_moneda)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 8, marginTop: 6 }}>
                  <span style={{ color: '#013978', fontSize: 15 }}>Utilidad (servicios)</span>
                  <input type="number" step="0.01" min="0" value={selected.aiu_utilidad_pct || ''} onChange={e => setSelected({ ...selected, aiu_utilidad_pct: parseFloat(e.target.value) || 0 })} placeholder="0" style={{ ...inputStyle, width: 70, padding: '4px 6px', textAlign: 'center', fontSize: 13 }} />
                  <span style={{ color: '#013978', fontSize: 15 }}>%</span>
                  <span style={{ color: '#013978', fontSize: 15, fontWeight: 600, minWidth: 130, textAlign: 'right' }}>{monedaSimbolo(selected.tipo_moneda)}{fmtMoney(utilidad, selected.tipo_moneda)}</span>
                </div>
                <p style={{ color: '#013978', fontSize: 15, marginTop: 6 }}>IVA servicios {selected.iva_servicios_pct ?? 19}% sobre Utilidad: <span style={{ color: '#013978', fontWeight: 600 }}>{monedaSimbolo(selected.tipo_moneda)}{fmtMoney(ivaServ, selected.tipo_moneda)}</span></p>
              </>
            ) : esAIU(selected) ? (
              <>
                <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 8, marginTop: 6 }}>
                  <span style={{ color: '#013978', fontSize: 15 }}>Administración</span>
                  <input type="number" step="0.01" min="0" value={selected.aiu_admin_pct || ''} onChange={e => setSelected({ ...selected, aiu_admin_pct: parseFloat(e.target.value) || 0 })} placeholder="0" style={{ ...inputStyle, width: 70, padding: '4px 6px', textAlign: 'center', fontSize: 13 }} />
                  <span style={{ color: '#013978', fontSize: 15 }}>%</span>
                  <span style={{ color: '#013978', fontSize: 15, fontWeight: 600, minWidth: 130, textAlign: 'right' }}>{monedaSimbolo(selected.tipo_moneda)}{fmtMoney(admin, selected.tipo_moneda)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 8, marginTop: 6 }}>
                  <span style={{ color: '#013978', fontSize: 15 }}>Imprevistos</span>
                  <input type="number" step="0.01" min="0" value={selected.aiu_imprev_pct || ''} onChange={e => setSelected({ ...selected, aiu_imprev_pct: parseFloat(e.target.value) || 0 })} placeholder="0" style={{ ...inputStyle, width: 70, padding: '4px 6px', textAlign: 'center', fontSize: 13 }} />
                  <span style={{ color: '#013978', fontSize: 15 }}>%</span>
                  <span style={{ color: '#013978', fontSize: 15, fontWeight: 600, minWidth: 130, textAlign: 'right' }}>{monedaSimbolo(selected.tipo_moneda)}{fmtMoney(imprev, selected.tipo_moneda)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 8, marginTop: 6 }}>
                  <span style={{ color: '#013978', fontSize: 15 }}>Utilidad</span>
                  <input type="number" step="0.01" min="0" value={selected.aiu_utilidad_pct || ''} onChange={e => setSelected({ ...selected, aiu_utilidad_pct: parseFloat(e.target.value) || 0 })} placeholder="0" style={{ ...inputStyle, width: 70, padding: '4px 6px', textAlign: 'center', fontSize: 13 }} />
                  <span style={{ color: '#013978', fontSize: 15 }}>%</span>
                  <span style={{ color: '#013978', fontSize: 15, fontWeight: 600, minWidth: 130, textAlign: 'right' }}>{monedaSimbolo(selected.tipo_moneda)}{fmtMoney(utilidad, selected.tipo_moneda)}</span>
                </div>
                <p style={{ color: '#013978', fontSize: 15, marginTop: 6 }}>IVA {selected.pct_impuesto}% sobre Utilidad:<span style={{ color: '#013978', fontWeight: 600 }}>{monedaSimbolo(selected.tipo_moneda)}{fmtMoney(impuesto, selected.tipo_moneda)}</span></p>
              </>
            ) : (
              <p style={{ color: '#013978', fontSize: 15 }}>IVA {selected.pct_impuesto}%:<span style={{ color: '#013978', fontWeight: 600 }}>{monedaSimbolo(selected.tipo_moneda)}{fmtMoney(impuesto, selected.tipo_moneda)}</span></p>
            )}
            <p style={{ color: '#000000', fontSize: 18, fontWeight: 800, marginTop: 8 }}>TOTAL{(esAIU(selected) || selected.mezclado_activo) ? ' GENERAL' : ''}: {monedaSimbolo(selected.tipo_moneda)}{fmtMoney(total, selected.tipo_moneda)}</p>
          </div>

          <div style={{ gridColumn: 'span 3', marginBottom: 16 }}>
            <label style={{ color: '#013978', fontSize: 12, fontWeight: 600, display: 'block', marginBottom: 4 }}>{t('lbl.observaciones')}</label>
            {verLectura ? <div className="ver-box">{selected.observaciones || '—'}</div> : <textarea value={selected.observaciones} onChange={e => setSelected({ ...selected, observaciones: e.target.value })} rows={3} style={{ ...inputStyle, resize: 'vertical' }} />}
          </div>

          </fieldset>
          {verLectura && (
            <p style={{ color: '#000000', fontSize: 13, fontWeight: 700, marginTop: 14 }}>
              👤 Creado por: {selected.creado_por || '—'}{selected.creado_por_usuario ? ` (${selected.creado_por_usuario})` : ''}{selected.creado_en ? ` · ${selected.creado_en}` : ''}
            </p>
          )}
          <div style={{ display: 'flex', gap: 10 }}>
            {!verLectura && <button type="submit" style={{ ...btnStyle, background: '#1e3a8a', color: '#ffffff' }}>{t('btn.guardar')}</button>}
            <button type="button" onClick={() => { setIsForm(false); setSelected(null); setVerLectura(false) }} style={{ ...btnStyle, background: '#64748b', color: '#ffffff' }}>{verLectura ? t('btn.volver') : t('btn.cancelar')}</button>
          </div>
        </form>
        {selected.id && <DocumentosPanel modulo="cotizaciones" registroId={selected.id} />}
      </div>
    )
  }

  // ── REPORT DATA ──
  const reportColumns = [
    { header: 'Código', key: 'codigo', width: 12 },
    { header: 'Empresa', key: 'cliente_nombre', width: 22 },
    { header: 'Emisión', key: 'emision', width: 10 },
    { header: 'Vence', key: 'vence', width: 10 },
    { header: 'Items', key: 'items', width: 6 },
    { header: 'Total', key: 'total', width: 14 },
    { header: 'Situación', key: 'situacion', width: 10 },
  ]
  const reportRows = filtered.map(c => {
    const { total } = calcTotals(c)
    return {
      codigo: c.codigo, cliente_nombre: c.cliente_nombre, emision: fDate(c.fecha_emision),
      vence: fDate(c.fecha_vencimiento), items: c.detalles.length, total: `${monedaSimbolo(c.tipo_moneda)}${fmtMoney(total, c.tipo_moneda)}`,
      situacion: c.situacion,
    }
  })

  // ── MAIN VIEW ──
  return (
    <div>
      <ModuleHeader title={t('page.cotizaciones.title')} subtitle={t('page.cotizaciones.subtitle')} />

      {permisos.crear && tab === 'registros' && (
        <div style={{ marginBottom: 20, display: 'flex', justifyContent: 'flex-end' }}>
          <button onClick={() => iniciarNuevaCotizacion()} style={{ ...btnStyle, background: '#1e3a8a', color: '#ffffff' }}>{t('page.cotizaciones.btnNuevo')}</button>
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, marginBottom: 20 }}>
        <button onClick={() => setTab('registros')} style={tabBtnStyle(tab === 'registros')}>📋 {t('tab.registros')}</button>
        <button onClick={() => setTab('reportes')} style={tabBtnStyle(tab === 'reportes')}>📊 {t('tab.reportes')}</button>
      </div>

      {tab === 'registros' && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16, flexWrap: 'wrap' }}>
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder={t('ph.buscarCotizacion')}
              style={{ ...inputStyle, maxWidth: 400 }} />
            {usuarioGlobal && (
              <select value={filtroPais} onChange={e => setFiltroPais(e.target.value)} className="pais-filtro" style={{ ...inputStyle, maxWidth: 240 }}>
                <option value="">🌎 {idioma === 'en' ? 'All countries' : 'Todos los países'}</option>
                {PAISES_ACTIVOS.map(p => <option key={p.codigo} value={p.codigo}>{p.bandera} {p.nombre}</option>)}
              </select>
            )}
          </div>
          <div style={{ borderRadius: 12, border: '1px solid #1e3a8a', overflow: 'hidden' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr>
                {[t('lbl.codigo'), t('lbl.empresa'), t('lbl.tipoIdentificacion'), t('lbl.nroDocumento'), (idioma === 'en' ? 'Quotation Type' : 'Tipo de Cotización'), t('lbl.ciudad'), t('lbl.pais'), t('lbl.fechaEmision'), idioma === 'en' ? 'Expires' : 'Vence', idioma === 'en' ? 'Items' : 'Items', t('lbl.total'), t('lbl.situacion'), idioma === 'en' ? 'Actions' : 'Acciones'].map(h => (
                  <th key={h} style={{ padding: '12px 14px', background: '#1e3a8a', color: '#fff', fontSize: 12, textAlign: 'left' }}>{h}</th>
                ))}
              </tr></thead>
              <tbody>
                {filtered.map((c, i) => {
                  const { total } = calcTotals(c)
                  const cli = clientes.find(cl => cl.id === c.cliente_id)
                  return (
                    <tr key={c.id} style={{ background: i % 2 === 0 ? 'rgba(255,255,255,0.03)' : 'transparent' }}>
                      <td style={{ padding: '10px 14px', borderBottom: '1px solid #e2e8f0', color: '#013978', fontSize: 13, fontFamily: 'monospace' }}>{c.codigo}</td>
                      <td style={{ padding: '10px 14px', borderBottom: '1px solid #e2e8f0', color: '#013978', fontSize: 13 }}>{c.cliente_nombre}</td>
                      <td style={{ padding: '10px 14px', borderBottom: '1px solid #e2e8f0', color: '#013978', fontSize: 13 }}>{cli?.tipo_identificacion || ''}</td>
                      <td style={{ padding: '10px 14px', borderBottom: '1px solid #e2e8f0', color: '#013978', fontSize: 13 }}>{cli?.nro_documento || ''}</td>
                      <td style={{ padding: '10px 14px', borderBottom: '1px solid #e2e8f0', color: '#013978', fontSize: 13 }}>{c.categoria || ''}</td>
                      <td style={{ padding: '10px 14px', borderBottom: '1px solid #e2e8f0', color: '#013978', fontSize: 13 }}>{cli?.ciudad || ''}</td>
                      <td style={{ padding: '10px 14px', borderBottom: '1px solid #e2e8f0', color: '#013978', fontSize: 13, whiteSpace: 'nowrap' }}>{etiquetaPais(c.pais)}</td>
                      <td style={{ padding: '10px 14px', borderBottom: '1px solid #e2e8f0', color: '#013978', fontSize: 13 }}>{fDate(c.fecha_emision)}</td>
                      <td style={{ padding: '10px 14px', borderBottom: '1px solid #e2e8f0', color: '#013978', fontSize: 13 }}>{fDate(c.fecha_vencimiento)}</td>
                      <td style={{ padding: '10px 14px', borderBottom: '1px solid #e2e8f0', color: '#013978', fontSize: 13, textAlign: 'center' }}>{c.detalles.length}</td>
                      <td style={{ padding: '10px 14px', borderBottom: '1px solid #e2e8f0', color: '#013978', fontSize: 13, fontWeight: 600 }}>{monedaSimbolo(c.tipo_moneda)}{fmtMoney(total, c.tipo_moneda)}</td>
                      <td style={{ padding: '10px 14px', borderBottom: '1px solid #e2e8f0' }}>
                        <span style={{ padding: '3px 10px', borderRadius: 20, fontSize: 11, fontWeight: 600, ...statusStyle(c.situacion) }}>{ts(c.situacion)}</span>
                      </td>
                      <td style={{ padding: '8px 10px', borderBottom: '1px solid #e2e8f0' }}>
                        <div style={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>
                          <button onClick={() => { setSelected(c); setVerLectura(true); setIsForm(true) }} style={{ ...btnStyle, padding: '3px 8px', fontSize: 9, background: '#ea580c', color: '#ffffff', border: '1px solid #f97316' }}>Ver</button>
                          <button onClick={() => generatePDF(c)} style={{ ...btnStyle, padding: '3px 8px', fontSize: 9, background: '#b91c1c', color: '#ffffff', border: '1px solid #dc2626' }}>PDF</button>
                          <button onClick={() => { setEmailTo(''); setEmailAsunto(''); setEmailMsg(''); setEmailModal(c) }} style={{ ...btnStyle, padding: '3px 8px', fontSize: 9, background: '#1e3a8a', color: '#ffffff', border: '1px solid #3b82f6' }}>Mail</button>
                          {(() => {
                            const con = allContactos.find(x => x.id === c.contacto_id)
                            const cli = allClientes.find(x => x.id === c.cliente_id)
                            const phone = con?.celular || con?.telefono || cli?.telefono || ''
                            const nombre = con ? con.nombre : (cli?.razon_social || c.cliente_nombre || '')
                            if (!isValidPhone(phone)) return null
                            const msg = idioma === 'en'
                              ? `Hi ${nombre}, we are sending you the quote ${c.codigo}.`
                              : `Hola ${nombre}, te enviamos la cotización ${c.codigo}.`
                            return (
                              <a href={buildWhatsAppLink(phone, msg)} target="_blank" rel="noopener noreferrer" style={{ ...btnStyle, padding: '3px 8px', fontSize: 9, background: '#25d366', color: '#ffffff', border: '1px solid #128c7e', textDecoration: 'none', display: 'inline-flex', alignItems: 'center' }}>WA</a>
                            )
                          })()}
                          {permisos.editar && !['Aprobada', 'Rechazada'].includes(c.situacion) && (
                            <button onClick={() => { setSelected(c); setIsForm(true) }} style={{ ...btnStyle, padding: '3px 8px', fontSize: 9, background: '#15803d', color: '#ffffff', border: '1px solid #16a34a' }}>Edit</button>
                          )}
                          {permisos.eliminar && c.situacion !== 'Anulada' && (
                            <button onClick={() => {
                              const motivo = prompt(`¿Anular cotización ${c.codigo}?\n\nMotivo (opcional):`, '')
                              if (motivo === null) return
                              const nota = motivo.trim() ? `\n\n[ANULADA] Motivo: ${motivo.trim()}` : '\n\n[ANULADA]'
                              updateCotizacion(c.id, { situacion: 'Anulada', observaciones: (c.observaciones || '') + nota })
                            }} style={{ ...btnStyle, padding: '3px 8px', fontSize: 9, background: '#78350f', color: '#ffffff', border: '1px solid #b45309' }}>Anul</button>
                          )}
                          {permisos.eliminar && (
                            <button onClick={() => {
                              if (confirm(`¿Eliminar definitivamente la cotización ${c.codigo}? Esta acción no se puede deshacer.`)) {
                                deleteCotizacion(c.id)
                                logAudit({ ...auditParams(), accion: 'ELIMINAR', registro_codigo: c.codigo, registro_nombre: c.cliente_nombre })
                              }
                            }} style={{ ...btnStyle, padding: '3px 8px', fontSize: 9, background: '#dc2626', color: '#ffffff', border: '1px solid #ef4444' }}>{idioma === 'en' ? 'Del' : 'Elim'}</button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
                {filtered.length === 0 && <tr><td colSpan={13} style={{ padding: 32, textAlign: 'center', color: '#013978', fontSize: 14 }}>No hay cotizaciones registradas</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}

      {tab === 'reportes' && (
        <ReportPanel title="Reporte de Cotizaciones" columns={reportColumns} rows={reportRows}
          filters={[{ label: 'Situación', key: 'situacion', options: [...new Set(cotizaciones.map(c => c.situacion).filter(Boolean))] }]} />
      )}
    </div>
  )
}

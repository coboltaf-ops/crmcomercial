'use client'
/**
 * CONSOLIDADO LATAM — Vista ejecutiva para Dirección LATAM (usuarios GLOBAL).
 *
 * ISLA AISLADA Y DE SOLO LECTURA:
 *  - No importa ni modifica ningún store existente.
 *  - Solo LEE las APIs públicas de listas (GET) y agrupa por país en el navegador.
 *  - No escribe nada: es imposible que altere datos.
 *  - Gated a usuarios GLOBAL (HQ/Dirección). Un usuario de país ve "sin acceso".
 *
 * Regla de moneda: el sistema registra los montos en EUROS (campo monto_estimado).
 * Aquí se muestran en US$ y Euros (tasa EUR_USD, ajustable). Al ser una base común,
 * los montos SÍ se suman entre países. Las comparaciones por cantidad siguen siendo
 * por número de registros.
 */
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useCurrentUserStore } from '@/features/usuarios-gestion/store/current-user-store'
import { esGlobal, PAISES_ACTIVOS } from '@/shared/lib/paises'

type Rec = Record<string, unknown>

const str = (v: unknown): string => (v == null ? '' : String(v))
const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : parseFloat(str(v).replace(/[^0-9.-]/g, ''))
  return Number.isFinite(n) ? n : 0
}
const paisDe = (r: Rec): string => str(r.pais)

/** ¿La oportunidad/oferta está CERRADA (ganada/perdida/etc.)? Si no, es abierta. */
const estaCerrada = (r: Rec): boolean =>
  /ganad|perdid|cerrad|desiert|anulad|rechaz|declin/i.test(str(r.situacion) + ' ' + str(r.etapa))

async function getList(path: string): Promise<Rec[]> {
  try {
    const r = await fetch(path, { cache: 'no-store' })
    if (!r.ok) return []
    const d: unknown = await r.json()
    if (Array.isArray(d)) return d as Rec[]
    if (d && typeof d === 'object') {
      const obj = d as Record<string, unknown>
      if (Array.isArray(obj.items)) return obj.items as Rec[]
      if (Array.isArray(obj.data)) return obj.data as Rec[]
    }
    return []
  } catch {
    return []
  }
}

interface Datos {
  clientes: Rec[]
  oportunidades: Rec[]
  ofertas: Rec[]
  cotizaciones: Rec[]
  seguimiento: Rec[]
}

interface ResumenPais {
  pais: string
  bandera: string
  nombre: string
  clientes: number
  oportunidades: number
  oportunidadesAbiertas: number
  pipeline: number
  ofertas: number
  cotizaciones: number
  seguimiento: number
  porEtapa: { etapa: string; n: number; montoEur: number }[]
}

const AZUL = '#013978'
const AZUL2 = '#1d4ed8'
const COLORES_PAIS: Record<string, string> = { Colombia: '#1d4ed8', 'Perú': '#0ea5e9', Ecuador: '#f59e0b' }

/** Un color por situación, para que las barras salgan de colores (no monocromo). */
const PALETA_SIT = ['#1d4ed8', '#0ea5e9', '#f59e0b', '#10b981', '#8b5cf6', '#ef4444', '#ec4899', '#14b8a6']
const COLOR_SITUACION: Record<string, string> = {
  'negociación': '#1d4ed8', 'negociacion': '#1d4ed8',
  'construcción oferta': '#0ea5e9', 'construccion oferta': '#0ea5e9',
  'en pausa': '#f59e0b', 'abierta': '#10b981',
  'ganada': '#16a34a', 'ganado': '#16a34a',
  'perdida': '#ef4444', 'perdido': '#ef4444', 'cerrada': '#64748b',
}
/** Perú va con su propia paleta: rojo, verde, naranja (y morado para una 4.ª). */
const PALETA_PERU = ['#ef4444', '#16a34a', '#f59e0b', '#8b5cf6']
const colorSituacion = (etapa: string, i: number, pais?: string): string => {
  if (pais === 'Perú') return PALETA_PERU[i % PALETA_PERU.length]
  return COLOR_SITUACION[etapa.trim().toLowerCase()] || PALETA_SIT[i % PALETA_SIT.length]
}

/** Tasa de cambio base del reporte. El sistema maneja los montos en EUROS (campo
 *  monto_estimado). Aquí se convierte a dólares. AJUSTABLE: cambiar al valor oficial. */
const EUR_USD = 1.08 // 1 € = 1,08 US$
const fmtEur = (eur: number): string => '€ ' + Math.round(eur).toLocaleString('es')
const fmtUsd = (eur: number): string => 'US$ ' + Math.round(eur * EUR_USD).toLocaleString('es')

function resumirPais(pais: string, bandera: string, nombre: string, d: Datos): ResumenPais {
  const delPais = (lista: Rec[]) => lista.filter((r) => paisDe(r) === pais)
  const cli = delPais(d.clientes)
  const opp = delPais(d.oportunidades)
  const abiertas = opp.filter((o) => !estaCerrada(o))
  const pipeline = abiertas.reduce((s, o) => s + (num(o.monto_estimado) || num(o.monto_real_oferta)), 0)
  // Por situación: cantidad (n) y monto en euros (base), ordenado por monto.
  const etapaMap = new Map<string, { n: number; montoEur: number }>()
  for (const o of opp) {
    const e = str(o.etapa) || str(o.situacion) || '—'
    const prev = etapaMap.get(e) || { n: 0, montoEur: 0 }
    prev.n += 1
    prev.montoEur += num(o.monto_estimado) || num(o.monto_real_oferta)
    etapaMap.set(e, prev)
  }
  const porEtapa = [...etapaMap.entries()]
    .map(([etapa, v]) => ({ etapa, n: v.n, montoEur: v.montoEur }))
    .sort((a, b) => b.montoEur - a.montoEur || b.n - a.n)
  return {
    pais, bandera, nombre,
    clientes: cli.length,
    oportunidades: opp.length,
    oportunidadesAbiertas: abiertas.length,
    pipeline,
    ofertas: delPais(d.ofertas).length,
    cotizaciones: delPais(d.cotizaciones).length,
    seguimiento: delPais(d.seguimiento).length,
    porEtapa,
  }
}

/* ── Componentes UI (todo inline, sin dependencias nuevas) ── */

function Kpi({ icono, label, valor, color = AZUL }: { icono: string; label: string; valor: string; color?: string }) {
  return (
    <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 12, padding: '12px 14px', flex: '1 1 110px', minWidth: 110 }}>
      <div style={{ fontSize: 11, color: '#64748b', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 5 }}>
        <span style={{ fontSize: 14 }}>{icono}</span>{label}
      </div>
      <div style={{ fontSize: 24, fontWeight: 900, color, marginTop: 4, lineHeight: 1.1 }}>{valor}</div>
    </div>
  )
}

function CardPais({ r }: { r: ResumenPais }) {
  const color = COLORES_PAIS[r.pais] || AZUL2
  const maxMonto = Math.max(1, ...r.porEtapa.map((e) => e.montoEur))
  const sinDatos = r.clientes + r.oportunidades + r.ofertas + r.cotizaciones + r.seguimiento === 0
  return (
    <div style={{ background: '#ffffff', borderRadius: 16, boxShadow: '0 4px 14px rgba(0,0,0,0.10)', overflow: 'hidden', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column' }}>
      <div style={{ background: color, padding: '14px 18px', display: 'flex', alignItems: 'center', gap: 10 }}>
        <span style={{ fontSize: 28 }}>{r.bandera}</span>
        <div>
          <div style={{ color: '#fff', fontSize: 18, fontWeight: 900, lineHeight: 1 }}>{r.nombre}</div>
          <div style={{ color: 'rgba(255,255,255,0.85)', fontSize: 11, fontWeight: 700, marginTop: 2 }}>
            {sinDatos ? 'Sin datos aún' : `${r.oportunidadesAbiertas} oportunidades abiertas`}
          </div>
        </div>
      </div>
      <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
          <Kpi icono="👥" label="Clientes" valor={r.clientes.toLocaleString()} color={color} />
          <Kpi icono="🎯" label="Oportunidades" valor={r.oportunidades.toLocaleString()} color={color} />
          <Kpi icono="📄" label="Ofertas" valor={r.ofertas.toLocaleString()} color={color} />
          <Kpi icono="🧾" label="Cotizaciones" valor={r.cotizaciones.toLocaleString()} color={color} />
        </div>
        <div style={{ background: '#f1f5f9', borderRadius: 12, padding: '12px 14px' }}>
          <div style={{ fontSize: 11, color: '#64748b', fontWeight: 700, marginBottom: 2 }}>💰 Pipeline abierto ({r.nombre})</div>
          <div style={{ fontSize: 22, fontWeight: 900, color }}>{fmtUsd(r.pipeline)}</div>
          <div style={{ fontSize: 14, fontWeight: 800, color: '#475569', marginTop: 1 }}>{fmtEur(r.pipeline)}</div>
          <div style={{ fontSize: 10, color: '#94a3b8', marginTop: 2 }}>Oportunidades abiertas · US$ y Euros</div>
        </div>
        {r.porEtapa.length > 0 && (
          <div>
            <div style={{ fontSize: 11, color: '#64748b', fontWeight: 700, marginBottom: 8 }}>📊 Por situación — monto y cantidad</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
              {r.porEtapa.map((e, i) => {
                const cs = colorSituacion(e.etapa, i, r.pais)
                return (
                <div key={e.etapa}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 3, gap: 8 }}>
                    <span style={{ fontSize: 12, color: '#334155', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ width: 10, height: 10, borderRadius: 3, background: cs, flexShrink: 0, display: 'inline-block' }} />
                      {e.etapa} · <span style={{ color: cs }}>{e.n} op.</span>
                    </span>
                    <span style={{ fontSize: 12, fontWeight: 900, color: cs, whiteSpace: 'nowrap' }}>{fmtUsd(e.montoEur)}</span>
                  </div>
                  {/* Barra en SVG (el fill sobrevive al modo alto contraste, igual que los anillos) */}
                  <svg width="100%" height={18} style={{ display: 'block' }} preserveAspectRatio="none">
                    <rect x={0} y={0} width="100%" height={18} rx={6} ry={6} fill="#eef2f7" stroke="#dbe4ee" />
                    <rect x={0} y={0} width={`${Math.max(6, (e.montoEur / maxMonto) * 100)}%`} height={18} rx={6} ry={6} fill={cs} />
                  </svg>
                  <div style={{ fontSize: 10, color: '#94a3b8', marginTop: 2, textAlign: 'right' }}>{fmtEur(e.montoEur)}</div>
                </div>
                )
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

function BarrasComparativas({ titulo, icono, datos }: { titulo: string; icono: string; datos: { pais: string; bandera: string; n: number }[] }) {
  const max = Math.max(1, ...datos.map((d) => d.n))
  return (
    <div style={{ background: '#ffffff', borderRadius: 16, boxShadow: '0 4px 14px rgba(0,0,0,0.10)', padding: 20, border: '1px solid #e2e8f0' }}>
      <div style={{ fontSize: 14, fontWeight: 800, color: AZUL, marginBottom: 14, display: 'flex', alignItems: 'center', gap: 6 }}>
        <span style={{ fontSize: 18 }}>{icono}</span>{titulo}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {datos.map((d) => (
          <div key={d.pais} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ width: 90, fontSize: 13, fontWeight: 700, color: '#334155' }}>{d.bandera} {d.pais}</div>
            <svg style={{ flex: 1, display: 'block' }} width="100%" height={28} preserveAspectRatio="none">
              <rect x={0} y={0} width="100%" height={28} rx={7} ry={7} fill="#d6e0ec" stroke="#c2d1e2" />
              <rect x={0} y={0} width={`${Math.max(8, (d.n / max) * 100)}%`} height={28} rx={7} ry={7} fill={COLORES_PAIS[d.pais] || AZUL2} />
            </svg>
            <div style={{ width: 44, fontSize: 16, fontWeight: 900, color: COLORES_PAIS[d.pais] || AZUL2, textAlign: 'right' }}>{d.n.toLocaleString()}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

/** Gráfico de ANILLO (donut) en SVG puro — sin dependencias. */
function Donut({ titulo, icono, datos }: { titulo: string; icono: string; datos: { pais: string; bandera: string; n: number }[] }) {
  const total = datos.reduce((s, d) => s + d.n, 0)
  const r = 54
  const C = 2 * Math.PI * r
  let acc = 0
  return (
    <div style={{ background: '#ffffff', borderRadius: 16, boxShadow: '0 4px 14px rgba(0,0,0,0.10)', padding: 20, border: '1px solid #e2e8f0' }}>
      <div style={{ fontSize: 14, fontWeight: 800, color: AZUL, marginBottom: 14, display: 'flex', alignItems: 'center', gap: 6 }}>
        <span style={{ fontSize: 18 }}>{icono}</span>{titulo}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 18, flexWrap: 'wrap' }}>
        <div style={{ position: 'relative', width: 140, height: 140, flexShrink: 0 }}>
          <svg width={140} height={140} viewBox="0 0 140 140" style={{ transform: 'rotate(-90deg)' }}>
            <circle cx={70} cy={70} r={r} fill="none" stroke="#eef2f7" strokeWidth={18} />
            {total > 0 && datos.map((d) => {
              const frac = d.n / total
              const dash = frac * C
              const el = (
                <circle key={d.pais} cx={70} cy={70} r={r} fill="none"
                  stroke={COLORES_PAIS[d.pais] || AZUL2} strokeWidth={18}
                  strokeDasharray={`${dash} ${C - dash}`} strokeDashoffset={-acc * C} />
              )
              acc += frac
              return el
            })}
          </svg>
          <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
            <div style={{ fontSize: 28, fontWeight: 900, color: AZUL, lineHeight: 1 }}>{total.toLocaleString()}</div>
            <div style={{ fontSize: 10, color: '#94a3b8', fontWeight: 700 }}>TOTAL</div>
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, flex: 1, minWidth: 120 }}>
          {datos.map((d) => {
            const pct = total > 0 ? Math.round((d.n / total) * 100) : 0
            return (
              <div key={d.pais} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                <span style={{ width: 12, height: 12, borderRadius: 3, background: COLORES_PAIS[d.pais] || AZUL2, flexShrink: 0 }} />
                <span style={{ fontWeight: 700, color: '#334155' }}>{d.bandera} {d.pais}</span>
                <span style={{ marginLeft: 'auto', fontWeight: 900, color: COLORES_PAIS[d.pais] || AZUL2 }}>{d.n.toLocaleString()}</span>
                <span style={{ fontSize: 11, color: '#94a3b8', width: 36, textAlign: 'right' }}>{pct}%</span>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

function TotalPill({ icono, label, valor }: { icono: string; label: string; valor: string }) {
  return (
    <div style={{ background: '#f1f5f9', border: '1px solid #e2e8f0', borderRadius: 12, padding: '12px 18px', display: 'flex', alignItems: 'center', gap: 12, flex: '1 1 150px', minWidth: 140 }}>
      <span style={{ fontSize: 26 }}>{icono}</span>
      <div>
        <div style={{ color: '#64748b', fontSize: 11, fontWeight: 700 }}>{label}</div>
        <div style={{ color: AZUL, fontSize: 26, fontWeight: 900, lineHeight: 1 }}>{valor}</div>
      </div>
    </div>
  )
}

export default function ConsolidadoPage() {
  const router = useRouter()
  const user = useCurrentUserStore((s) => s.user)
  const [cargando, setCargando] = useState(true)
  const [datos, setDatos] = useState<Datos | null>(null)

  useEffect(() => {
    let vivo = true
    ;(async () => {
      const [clientes, oportunidades, ofertas, cotizaciones, seguimiento] = await Promise.all([
        getList('/api/clientes'),
        getList('/api/oportunidades'),
        getList('/api/ofertas'),
        getList('/api/cotizaciones'),
        getList('/api/seguimiento-oferta'),
      ])
      if (!vivo) return
      setDatos({ clientes, oportunidades, ofertas, cotizaciones, seguimiento })
      setCargando(false)
    })()
    return () => { vivo = false }
  }, [])

  // El layout ya redirige a /login si no hay usuario. Guarda por si acaso.
  if (!user) return null

  // Compuerta: solo Dirección / HQ (usuarios GLOBAL). Sin tocar el motor de roles.
  if (!esGlobal(user.pais)) {
    return (
      <div style={{ background: '#fff', borderRadius: 16, padding: 40, textAlign: 'center', color: AZUL, boxShadow: '0 4px 14px rgba(0,0,0,0.1)' }}>
        <div style={{ fontSize: 40, marginBottom: 10 }}>🔒</div>
        <h2 style={{ margin: 0, fontWeight: 800 }}>Vista exclusiva de Dirección LATAM</h2>
        <p style={{ color: '#64748b', marginTop: 8 }}>Esta pantalla consolida los países y solo está disponible para la Dirección (acceso GLOBAL).</p>
        <button onClick={() => router.push('/dashboard')} style={{ marginTop: 16, padding: '10px 24px', borderRadius: 10, background: AZUL2, color: '#fff', border: 'none', fontWeight: 700, cursor: 'pointer' }}>Volver al Dashboard</button>
      </div>
    )
  }

  const resumenes: ResumenPais[] = datos
    ? PAISES_ACTIVOS.map((p) => resumirPais(p.codigo, p.bandera, p.nombre, datos))
    : []

  const totClientes = resumenes.reduce((s, r) => s + r.clientes, 0)
  const totOport = resumenes.reduce((s, r) => s + r.oportunidades, 0)
  const totAbiertas = resumenes.reduce((s, r) => s + r.oportunidadesAbiertas, 0)
  const totOfertas = resumenes.reduce((s, r) => s + r.ofertas, 0)
  const totCotiz = resumenes.reduce((s, r) => s + r.cotizaciones, 0)
  const totPipelineEur = resumenes.reduce((s, r) => s + r.pipeline, 0)

  return (
    // forcedColorAdjust:'none' → que el modo "alto contraste" / forced-colors del
    // navegador NO borre los fondos de las barras (si no, salen blancas).
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20, forcedColorAdjust: 'none' }}>
      {/* Encabezado */}
      <div style={{ background: `linear-gradient(135deg, ${AZUL} 0%, ${AZUL2} 100%)`, borderRadius: 18, padding: '22px 26px', boxShadow: '0 8px 24px rgba(0,0,0,0.2)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <div style={{ color: '#fff', fontSize: 26, fontWeight: 900, display: 'flex', alignItems: 'center', gap: 10 }}>
              🌎 Consolidado LATAM
            </div>
            <div style={{ color: 'rgba(255,255,255,0.85)', fontSize: 13, fontWeight: 600, marginTop: 4 }}>
              Primero cada país por separado · luego el resumen de todos · solo lectura
            </div>
          </div>
        </div>
      </div>

      {cargando && (
        <div style={{ background: '#fff', borderRadius: 16, padding: 50, textAlign: 'center', color: '#64748b', fontWeight: 700 }}>
          Cargando datos de los tres países…
        </div>
      )}

      {!cargando && (
        <>
          {/* ══ PRIMERO: cada país por separado ══ */}
          <div style={{ color: '#fff', fontSize: 15, fontWeight: 800, opacity: 0.9, display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 18 }}>🗂️</span> Por país
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 18 }}>
            {resumenes.map((r) => <CardPais key={r.pais} r={r} />)}
          </div>

          {/* ══ DESPUÉS: resumen de TODOS los países juntos ══ */}
          <div style={{ background: '#ffffff', borderRadius: 18, boxShadow: '0 6px 20px rgba(0,0,0,0.12)', border: '1px solid #e2e8f0', padding: 22, display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div style={{ fontSize: 18, fontWeight: 900, color: AZUL, display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 22 }}>📊</span> Resumen de todos los países
            </div>
            {/* Totales (cantidades — se pueden sumar) */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
              <TotalPill icono="👥" label="Clientes" valor={totClientes.toLocaleString()} />
              <TotalPill icono="🎯" label="Oportunidades" valor={totOport.toLocaleString()} />
              <TotalPill icono="🔥" label="Abiertas" valor={totAbiertas.toLocaleString()} />
              <TotalPill icono="📄" label="Ofertas" valor={totOfertas.toLocaleString()} />
              <TotalPill icono="🧾" label="Cotizaciones" valor={totCotiz.toLocaleString()} />
            </div>
            {/* Pipeline total LATAM — en US$ y Euros (base común, sí se suma) */}
            <div style={{ background: `linear-gradient(135deg, ${AZUL} 0%, ${AZUL2} 100%)`, borderRadius: 14, padding: '16px 20px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <div style={{ color: 'rgba(255,255,255,0.9)', fontSize: 13, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 22 }}>💰</span> Pipeline abierto LATAM
              </div>
              <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap' }}>
                <div>
                  <div style={{ color: 'rgba(255,255,255,0.7)', fontSize: 10, fontWeight: 700 }}>US$</div>
                  <div style={{ color: '#fff', fontSize: 24, fontWeight: 900, lineHeight: 1 }}>{fmtUsd(totPipelineEur)}</div>
                </div>
                <div>
                  <div style={{ color: 'rgba(255,255,255,0.7)', fontSize: 10, fontWeight: 700 }}>Euros</div>
                  <div style={{ color: '#fff', fontSize: 24, fontWeight: 900, lineHeight: 1 }}>{fmtEur(totPipelineEur)}</div>
                </div>
              </div>
            </div>
            {/* Gráficos de anillo — distribución por país */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 18 }}>
              <Donut titulo="Distribución de clientes por país" icono="👥"
                datos={resumenes.map((r) => ({ pais: r.pais, bandera: r.bandera, n: r.clientes }))} />
              <Donut titulo="Distribución de oportunidades por país" icono="🎯"
                datos={resumenes.map((r) => ({ pais: r.pais, bandera: r.bandera, n: r.oportunidades }))} />
            </div>
            {/* Barras comparativas (por cantidad) */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 18 }}>
              <BarrasComparativas titulo="Clientes por país" icono="👥"
                datos={resumenes.map((r) => ({ pais: r.pais, bandera: r.bandera, n: r.clientes }))} />
              <BarrasComparativas titulo="Oportunidades por país" icono="🎯"
                datos={resumenes.map((r) => ({ pais: r.pais, bandera: r.bandera, n: r.oportunidades }))} />
            </div>
            <div style={{ textAlign: 'center', color: '#94a3b8', fontSize: 11 }}>
              Montos en Euros (base del sistema) y US$ con tasa 1 € = {EUR_USD.toLocaleString('es')} US$. Las cantidades son número de registros.
            </div>
          </div>
        </>
      )}
    </div>
  )
}

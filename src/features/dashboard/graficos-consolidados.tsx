'use client'
import React, { useEffect, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import { PAISES_ACTIVOS, monedaDePais } from '@/shared/lib/paises'
import { fmtMoney } from '@/shared/lib/format-number'
import { useOportunidadesStore, type Oportunidad } from '@/features/oportunidades/store/oportunidades-store'
import { useOfertasStore } from '@/features/ofertas/store/ofertas-store'
import type { Oferta } from '@/features/ofertas/types'

/**
 * Gráficos Consolidados — vista regional multipaís para la Dirección LATAM.
 * Muestra Oportunidades y Ofertas de TODOS los países a la vez, desglosadas por
 * país, SIN depender del filtro de país del menú (ese es justo el punto: no
 * entrar/salir de cada país para revisar la situación de cada uno).
 * Se renderiza solo para quien puede verla (ver `puedeVerConsolidado` en el dashboard).
 */

const COLOR_PAIS: Record<string, string> = {
  Colombia: '#1d4ed8', 'Perú': '#b91c1c', Ecuador: '#d97706',
}
const SIT_OFERTA = ['Ganada', 'Enviada', 'Borrador', 'Perdida'] as const
const COLOR_SIT: Record<string, string> = {
  Ganada: '#16a34a', Enviada: '#2563eb', Borrador: '#94a3b8', Perdida: '#dc2626',
}

const valorOport = (o: Oportunidad): number =>
  o.valor_estimado ?? o.monto_estimado ?? o.estimado_cop ?? 0

// ── Barras horizontales simples ───────────────────────────────────────────────
function BarsH({ data, suffix = '' }: { data: { label: string; value: number; color: string }[]; suffix?: string }) {
  const max = Math.max(1, ...data.map(d => d.value))
  if (!data.some(d => d.value > 0)) return <Empty />
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {data.map(d => (
        <div key={d.label} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ width: 150, fontSize: 13, color: '#334155', fontWeight: 700, textAlign: 'right' }}>{d.label}</div>
          <div style={{ flex: 1, background: '#f1f5f9', borderRadius: 8, height: 24, position: 'relative', overflow: 'hidden' }}>
            <div style={{ width: `${(d.value / max) * 100}%`, background: d.color, height: '100%', borderRadius: 8, minWidth: d.value > 0 ? 4 : 0 }} />
          </div>
          <div style={{ width: 78, fontSize: 13, fontWeight: 800, color: '#0f172a', textAlign: 'right' }}>{d.value.toLocaleString()}{suffix}</div>
        </div>
      ))}
    </div>
  )
}

// ── Barras apiladas (una fila por país; segmentos por situación) ──────────────
function StackedH({ rows }: { rows: { label: string; total: number; segs: { key: string; value: number; color: string }[] }[] }) {
  const max = Math.max(1, ...rows.map(r => r.total))
  if (!rows.some(r => r.total > 0)) return <Empty />
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {rows.map(r => (
        <div key={r.label} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ width: 150, fontSize: 13, color: '#334155', fontWeight: 700, textAlign: 'right' }}>{r.label}</div>
          <div style={{ flex: 1, background: '#f1f5f9', borderRadius: 8, height: 24, display: 'flex', overflow: 'hidden' }}>
            {r.segs.filter(s => s.value > 0).map(s => (
              <div key={s.key} title={`${s.key}: ${s.value}`}
                style={{ width: `${(s.value / max) * 100}%`, background: s.color, height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                {(s.value / max) * 100 > 7 && <span style={{ color: '#fff', fontSize: 11, fontWeight: 800 }}>{s.value}</span>}
              </div>
            ))}
          </div>
          <div style={{ width: 78, fontSize: 13, fontWeight: 800, color: '#0f172a', textAlign: 'right' }}>{r.total.toLocaleString()}</div>
        </div>
      ))}
    </div>
  )
}

function Empty() {
  return <div style={{ padding: '28px 0', textAlign: 'center', color: '#94a3b8', fontSize: 13, fontWeight: 600 }}>— Sin datos —</div>
}

const card: React.CSSProperties = { background: '#ffffff', border: '2px solid #dc2626', borderRadius: 16, padding: 24, marginBottom: 20 }
const h2: React.CSSProperties = { color: '#000000', fontSize: 16, fontWeight: 700, marginBottom: 16 }

export function GraficosConsolidados({ idioma = 'es' }: { idioma?: 'es' | 'en' }) {
  const L = (es: string, en: string) => (idioma === 'en' ? en : es)
  const router = useRouter()
  const oportunidades = useOportunidadesStore(s => s.oportunidades)
  const loadOportunidades = useOportunidadesStore(s => s.loadOportunidades)
  const ofertas = useOfertasStore(s => s.ofertas)
  const loadOfertas = useOfertasStore(s => s.loadOfertas)

  useEffect(() => { loadOportunidades(); loadOfertas() }, [loadOportunidades, loadOfertas])

  const porPais = useMemo(() => PAISES_ACTIVOS.map(p => {
    const ops = oportunidades.filter(o => (o.pais || '') === p.codigo)
    const ofs = ofertas.filter(f => (f.pais || '') === p.codigo)
    const ganadas = ofs.filter(f => (f.situacion || '') === 'Ganada').length
    const decididas = ofs.filter(f => ['Ganada', 'Perdida'].includes(f.situacion || '')).length
    const valorOps = ops.reduce((s, o) => s + valorOport(o), 0)
    return {
      pais: p,
      color: COLOR_PAIS[p.codigo] || '#dc2626',
      moneda: monedaDePais(p.codigo),
      ops, ofs, ganadas, decididas, valorOps,
      tasa: decididas ? Math.round((ganadas / decididas) * 100) : 0,
    }
  }), [oportunidades, ofertas])

  const totalOps = oportunidades.length
  const totalOfs = ofertas.length
  const totalGanadas = ofertas.filter(f => (f.situacion || '') === 'Ganada').length

  // Datos para gráficos
  const barsOportunidades = porPais.map(x => ({ label: `${x.pais.bandera} ${x.pais.nombre}`, value: x.ops.length, color: x.color }))
  const stackOfertas = porPais.map(x => ({
    label: `${x.pais.bandera} ${x.pais.nombre}`,
    total: x.ofs.length,
    segs: SIT_OFERTA.map(s => ({ key: s, value: x.ofs.filter(f => (f.situacion || '') === s).length, color: COLOR_SIT[s] })),
  }))
  // Pipeline consolidado por etapa (todos los países)
  const etapas = useMemo(() => {
    const m = new Map<string, number>()
    oportunidades.forEach(o => { const e = (o.etapa || '').trim() || L('Sin etapa', 'No stage'); m.set(e, (m.get(e) || 0) + 1) })
    return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value, color: '#dc2626' }))
  }, [oportunidades, idioma]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div style={{ marginBottom: 24 }}>
      {/* Encabezado premium (banda navy) */}
      <div style={{ background: 'linear-gradient(90deg,#0b1d4a,#1e3a8a)', borderRadius: 16, padding: '18px 24px', marginBottom: 16, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <div style={{ color: '#fff', fontSize: 20, fontWeight: 800 }}>📊 {L('Gráficos Consolidados', 'Consolidated Charts')}</div>
          <div style={{ color: '#cbd5e1', fontSize: 13, marginTop: 2 }}>
            {L('Vista regional LATAM — Oportunidades y Ofertas de cada país, sin cambiar de país', 'LATAM regional view — Opportunities and Offers per country, no country switching')}
          </div>
        </div>
        <span style={{ padding: '6px 16px', borderRadius: 20, fontSize: 13, fontWeight: 800, background: '#fff', color: '#0b1d4a' }}>
          🌎 {L('Todos los países', 'All countries')}
        </span>
      </div>

      {/* KPIs por país */}
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(auto-fit, minmax(230px, 1fr))`, gap: 14, marginBottom: 20 }}>
        {porPais.map(x => (
          <div key={x.pais.codigo} style={{ ...card, marginBottom: 0, borderColor: x.color, cursor: 'default' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
              <span style={{ fontSize: 22 }}>{x.pais.bandera}</span>
              <span style={{ fontWeight: 800, fontSize: 16, color: '#0f172a' }}>{x.pais.nombre}</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <Kpi label={L('Oportunidades', 'Opportunities')} value={x.ops.length} color={x.color} />
              <Kpi label={L('Ofertas', 'Offers')} value={x.ofs.length} color={x.color} />
              <Kpi label={L('Ganadas', 'Won')} value={x.ganadas} color="#16a34a" />
              <Kpi label={L('Tasa de éxito', 'Win rate')} value={`${x.tasa}%`} color={x.tasa >= 50 ? '#16a34a' : '#dc2626'} />
            </div>
            <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid #f1f5f9' }}>
              <div style={{ fontSize: 11, color: '#64748b', fontWeight: 700 }}>{L('Valor estimado (pipeline)', 'Estimated value (pipeline)')}</div>
              <div style={{ fontSize: 16, fontWeight: 800, color: '#0f172a' }}>{x.moneda.simbolo} {fmtMoney(x.valorOps, x.moneda.nombre)}</div>
            </div>
          </div>
        ))}
      </div>

      {/* Totales región */}
      <div style={{ ...card, display: 'flex', gap: 28, flexWrap: 'wrap', alignItems: 'center' }}>
        <Tot label={L('Oportunidades (región)', 'Opportunities (region)')} value={totalOps} />
        <Tot label={L('Ofertas (región)', 'Offers (region)')} value={totalOfs} />
        <Tot label={L('Ofertas ganadas', 'Won offers')} value={totalGanadas} color="#16a34a" />
        <Tot label={L('Países', 'Countries')} value={PAISES_ACTIVOS.length} />
      </div>

      {/* Oportunidades por país */}
      <div style={card}>
        <h2 style={h2}>🎯 {L('Oportunidades por país', 'Opportunities by country')}</h2>
        <BarsH data={barsOportunidades} />
      </div>

      {/* Ofertas por situación, por país */}
      <div style={card}>
        <h2 style={h2}>📄 {L('Ofertas por situación, por país', 'Offers by status, by country')}</h2>
        <StackedH rows={stackOfertas} />
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginTop: 14 }}>
          {SIT_OFERTA.map(s => (
            <span key={s} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, color: '#334155' }}>
              <span style={{ width: 12, height: 12, borderRadius: 3, background: COLOR_SIT[s], display: 'inline-block' }} />{s}
            </span>
          ))}
        </div>
      </div>

      {/* Pipeline por etapa (consolidado) */}
      <div style={card}>
        <h2 style={h2}>📈 {L('Pipeline de Oportunidades por etapa (todos los países)', 'Opportunity pipeline by stage (all countries)')}</h2>
        <BarsH data={etapas} />
      </div>

      <div style={{ textAlign: 'right' }}>
        <button onClick={() => router.push('/oportunidades')}
          style={{ background: '#dc2626', color: '#fff', border: 'none', borderRadius: 10, padding: '10px 18px', fontWeight: 800, fontSize: 13, cursor: 'pointer' }}>
          {L('Ir a Oportunidades', 'Go to Opportunities')} →
        </button>
      </div>
    </div>
  )
}

function Kpi({ label, value, color }: { label: string; value: number | string; color: string }) {
  return (
    <div style={{ background: '#f8fafc', borderRadius: 10, padding: '8px 10px' }}>
      <div style={{ fontSize: 11, color: '#64748b', fontWeight: 700 }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 800, color }}>{value}</div>
    </div>
  )
}

function Tot({ label, value, color = '#0f172a' }: { label: string; value: number; color?: string }) {
  return (
    <div>
      <div style={{ fontSize: 12, color: '#64748b', fontWeight: 700 }}>{label}</div>
      <div style={{ fontSize: 28, fontWeight: 800, color }}>{value.toLocaleString()}</div>
    </div>
  )
}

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
 * UN PANEL POR PAÍS: cada país (Colombia, Perú, Ecuador) con SUS propios KPIs,
 * su pipeline de oportunidades por etapa y sus ofertas por situación. Así se
 * revisa la situación de cada país de un vistazo, sin entrar/salir de cada uno.
 * Ignora a propósito el filtro de país del menú (ese es el punto).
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
  if (!data.length || !data.some(d => d.value > 0)) return <Empty />
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {data.map(d => (
        <div key={d.label} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{ width: 118, fontSize: 12, color: '#334155', fontWeight: 700, textAlign: 'right', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={d.label}>{d.label}</div>
          <div style={{ flex: 1, background: '#f1f5f9', borderRadius: 7, height: 20, position: 'relative', overflow: 'hidden' }}>
            <div style={{ width: `${(d.value / max) * 100}%`, background: d.color, height: '100%', borderRadius: 7, minWidth: d.value > 0 ? 4 : 0 }} />
          </div>
          <div style={{ width: 44, fontSize: 12, fontWeight: 800, color: '#0f172a', textAlign: 'right' }}>{d.value.toLocaleString()}{suffix}</div>
        </div>
      ))}
    </div>
  )
}

function Empty() {
  return <div style={{ padding: '22px 0', textAlign: 'center', color: '#94a3b8', fontSize: 12, fontWeight: 600 }}>— Sin datos —</div>
}

const card: React.CSSProperties = { background: '#ffffff', border: '2px solid #dc2626', borderRadius: 16, padding: 20, marginBottom: 18 }
const subTit: React.CSSProperties = { color: '#0f172a', fontSize: 13, fontWeight: 800, marginBottom: 10, display: 'flex', alignItems: 'center', gap: 6 }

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
    // Pipeline por etapa (de este país)
    const etMap = new Map<string, number>()
    ops.forEach(o => { const e = (o.etapa || '').trim() || L('Sin etapa', 'No stage'); etMap.set(e, (etMap.get(e) || 0) + 1) })
    const etapas = [...etMap.entries()].sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value, color: COLOR_PAIS[p.codigo] || '#dc2626' }))
    // Ofertas por situación (de este país)
    const situaciones = SIT_OFERTA.map(s => ({ label: s, value: ofs.filter(f => (f.situacion || '') === s).length, color: COLOR_SIT[s] }))
    return {
      pais: p,
      color: COLOR_PAIS[p.codigo] || '#dc2626',
      moneda: monedaDePais(p.codigo),
      ops, ofs, ganadas, valorOps, etapas, situaciones,
      tasa: decididas ? Math.round((ganadas / decididas) * 100) : 0,
    }
  }), [oportunidades, ofertas, idioma]) // eslint-disable-line react-hooks/exhaustive-deps

  const totalOps = oportunidades.length
  const totalOfs = ofertas.length
  const totalGanadas = ofertas.filter(f => (f.situacion || '') === 'Ganada').length

  return (
    <div style={{ marginBottom: 24 }}>
      {/* Encabezado premium (banda navy) */}
      <div style={{ background: 'linear-gradient(90deg,#0b1d4a,#1e3a8a)', borderRadius: 16, padding: '18px 24px', marginBottom: 16, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <div style={{ color: '#fff', fontSize: 20, fontWeight: 800 }}>📊 {L('Gráficos Consolidados', 'Consolidated Charts')}</div>
          <div style={{ color: '#cbd5e1', fontSize: 13, marginTop: 2 }}>
            {L('Un panel por país — Oportunidades y Ofertas de cada país, sin cambiar de país', 'One panel per country — Opportunities and Offers per country, no country switching')}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 22, flexWrap: 'wrap' }}>
          <MiniTot label={L('Oportunidades', 'Opportunities')} value={totalOps} />
          <MiniTot label={L('Ofertas', 'Offers')} value={totalOfs} />
          <MiniTot label={L('Ganadas', 'Won')} value={totalGanadas} />
        </div>
      </div>

      {/* UN PANEL POR PAÍS */}
      {porPais.map(x => (
        <div key={x.pais.codigo} style={{ ...card, borderColor: x.color, borderLeft: `8px solid ${x.color}` }}>
          {/* Cabecera del país */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
            <span style={{ fontSize: 26 }}>{x.pais.bandera}</span>
            <span style={{ fontWeight: 800, fontSize: 19, color: '#0f172a' }}>{x.pais.nombre}</span>
            <span style={{ marginLeft: 'auto', fontSize: 12, color: '#64748b', fontWeight: 700 }}>{L('Valor estimado', 'Estimated value')}: <b style={{ color: '#0f172a', fontSize: 14 }}>{x.moneda.simbolo} {fmtMoney(x.valorOps, x.moneda.nombre)}</b></span>
          </div>

          {/* KPIs del país */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: 10, marginBottom: 16 }}>
            <Kpi label={L('Oportunidades', 'Opportunities')} value={x.ops.length} color={x.color} />
            <Kpi label={L('Ofertas', 'Offers')} value={x.ofs.length} color={x.color} />
            <Kpi label={L('Ganadas', 'Won')} value={x.ganadas} color="#16a34a" />
            <Kpi label={L('Tasa de éxito', 'Win rate')} value={`${x.tasa}%`} color={x.tasa >= 50 ? '#16a34a' : '#dc2626'} />
          </div>

          {/* Dos gráficos del país, lado a lado */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 20 }}>
            <div style={{ background: '#f8fafc', borderRadius: 12, padding: 14 }}>
              <div style={subTit}>🎯 {L('Pipeline por etapa', 'Pipeline by stage')}</div>
              <BarsH data={x.etapas} />
            </div>
            <div style={{ background: '#f8fafc', borderRadius: 12, padding: 14 }}>
              <div style={subTit}>📄 {L('Ofertas por situación', 'Offers by status')}</div>
              <BarsH data={x.situaciones} />
            </div>
          </div>
        </div>
      ))}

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
    <div style={{ background: '#f8fafc', borderRadius: 10, padding: '8px 10px', textAlign: 'center' }}>
      <div style={{ fontSize: 11, color: '#64748b', fontWeight: 700 }}>{label}</div>
      <div style={{ fontSize: 24, fontWeight: 800, color }}>{value}</div>
    </div>
  )
}

function MiniTot({ label, value }: { label: string; value: number }) {
  return (
    <div style={{ textAlign: 'center' }}>
      <div style={{ fontSize: 11, color: '#cbd5e1', fontWeight: 700 }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 800, color: '#fff' }}>{value.toLocaleString()}</div>
    </div>
  )
}

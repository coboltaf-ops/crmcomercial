'use client'
import { useState, useEffect, useRef, Fragment } from 'react'
import { useRouter, usePathname } from 'next/navigation'
import { useCurrentUserStore } from '@/features/usuarios-gestion/store/current-user-store'
import { useModulosStore } from '@/features/modulos/store/modulos-store'
import { useAsistenteStore } from '@/shared/stores/asistente-store'
import { useClientesStore } from '@/features/clientes/store/clientes-store'
import { useEmpresaStore } from '@/features/empresa/store/empresa-store'
import { useReferenceStore } from '@/features/referencias/store/reference-store'
import { useFlujoListener } from '@/features/flujos/lib/useFlujoListener'
import { useAutoSeed } from '@/shared/hooks/use-auto-seed'
import { useI18nStore } from '@/shared/i18n/use-t'
import { usePaisFiltroStore } from '@/features/ui/pais-filtro-store'
import { esGlobal, PAISES_ACTIVOS, etiquetaPais } from '@/shared/lib/paises'
import AsistenteVoz from '@/shared/components/asistente-voz'
import AutoUpdate from '@/shared/components/auto-update'

const ROUTE_KEYWORDS: { keywords: string[]; href: string; label: string }[] = [
  { keywords: ['empresa', 'empresas', 'cliente', 'clientes'], href: '/clientes', label: 'Empresas' },
  { keywords: ['contacto', 'contactos'], href: '/contactos', label: 'Contactos' },
  { keywords: ['producto', 'productos', 'servicio', 'servicios'], href: '/productos', label: 'Productos' },
  { keywords: ['cotizacion', 'cotizaciones', 'cotización', 'cotizaciones', 'proforma'], href: '/cotizaciones', label: 'Cotizaciones' },
  { keywords: ['prospecto', 'prospectos', 'lead', 'leads'], href: '/prospectos', label: 'Prospectos' },
  { keywords: ['pqrs', 'queja', 'reclamo', 'peticion', 'petición', 'solicitud'], href: '/pqrs', label: 'PQRS' },
  { keywords: ['oportunidad', 'oportunidades', 'negocio', 'oport'], href: '/oportunidades', label: 'Oportunidades' },
  { keywords: ['correo', 'correos', 'emails', 'email', 'correos enviados'], href: '/correos', label: 'Correos Enviados' },
  { keywords: ['tarea', 'tareas', 'asignacion', 'asignaciones', 'pendiente', 'pendientes'], href: '/tareas', label: 'Tareas' },
  { keywords: ['flujo', 'flujos', 'automatizacion', 'automatizaciones', 'workflow', 'automatizar'], href: '/flujos', label: 'Automatizaciones' },
  { keywords: ['disenador', 'diseñador', 'plantilla correo', 'plantillas correo', 'disenar correo', 'template'], href: '/disenador-correos', label: 'Diseñador Correos' },
  { keywords: ['marketing', 'email marketing', 'campana', 'campanas', 'masivo', 'mailing'], href: '/email-marketing', label: 'Email Marketing' },
  { keywords: ['mi empresa', 'datos empresa', 'datos-empresa'], href: '/datos-empresa', label: 'Mi Empresa' },
  { keywords: ['usuario', 'usuarios', 'user'], href: '/usuarios', label: 'Usuarios' },
  { keywords: ['referencia', 'referencias', 'catalogos', 'catálogos'], href: '/referencias', label: 'Referencias' },
  { keywords: ['dashboard', 'inicio', 'home', 'principal', 'menu', 'menú'], href: '/dashboard', label: 'Dashboard' },
]

// Etiquetas del menú lateral en inglés (por id de módulo)
const MENU_EN: Record<string, string> = {
  dashboard: 'Dashboard',
  clientes: 'Companies',
  contactos: 'Contacts',
  prospectos: 'Prospects',
  oportunidades: 'Opportunities',
  'repositorio-oportunidades-perdidas': 'Lost Opportunities Archive',
  proyectos: 'Projects',
  proveedores: 'Suppliers',
  productos: 'Products',
  cotizaciones: 'Quotes',
  pqrs: 'PQRS',
  correos: 'Sent Emails',
  tareas: 'Tasks',
  referencias: 'References',
  'factores-monedas': 'Currency Conversion Factors',
  manual: 'CRM Manual',
  usuarios: 'Users',
  'email-marketing': 'Email Marketing',
  flujos: 'Automations',
  'datos-empresa': 'My Company',
  'disenador-correos': 'Email Designer',
  modulos: 'Modules',
  auditoria: 'Audit',
}

function resolveRoute(text: string): { href: string; label: string } | null {
  const t = text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  for (const r of ROUTE_KEYWORDS) {
    if (r.keywords.some(k => t.includes(k))) return r
  }
  return null
}

export default function MainLayout({ children }: { children: React.ReactNode }) {
  useAutoSeed()
  useFlujoListener()
  const router = useRouter()
  const pathname = usePathname()
  const user = useCurrentUserStore(s => s.user)
  const logout = useCurrentUserStore(s => s.logout)
  const modulos = useModulosStore(s => s.modulos)
  const clientes = useClientesStore(s => s.clientes)
  const empresas = useEmpresaStore(s => s.empresas)
  const loadEmpresas = useEmpresaStore(s => s.loadEmpresas)
  const loadReferencias = useReferenceStore(s => s.loadReferencias)
  const empresa = empresas[0]
  const idioma = useI18nStore(s => s.idioma)
  const setIdioma = useI18nStore(s => s.setIdioma)
  const usuarioGlobal = esGlobal(user?.pais || '')
  const paisFiltro = usePaisFiltroStore(s => s.paisFiltro)
  const setPaisFiltro = usePaisFiltroStore(s => s.setPaisFiltro)

  // Limpieza única: borrar datos viejos de los módulos guardados en el
  // navegador (versión antigua). Ya no se usan — los datos viven en KV.
  // Esto evita que reaparezca data de ejemplo al quedar KV vacío.
  useEffect(() => {
    if (typeof window === 'undefined') return
    const legacyKeys = [
      'crm-clientes-storage', 'crm-contactos-storage', 'crm-oportunidades-storage',
      'crm-cotizaciones-storage', 'crm-tareas-storage', 'crm-prospectos-storage',
      'crm-productos-storage', 'crm-pqrs-storage', 'crm-proyectos-storage',
      'crm-referencias-storage',
    ]
    legacyKeys.forEach(k => { try { window.localStorage.removeItem(k) } catch { /* ignore */ } })
  }, [])

  // Cargar datos de empresa (logo, etc.) y referencias desde KV para toda la app
  useEffect(() => {
    loadEmpresas()
    loadReferencias()
  }, [loadEmpresas, loadReferencias])
  const { setPending } = useAsistenteStore()
  const [collapsed, setCollapsed] = useState(false)
  const [showAsistente, setShowAsistente] = useState(false)
  const [comando, setComando] = useState('')
  const [hint, setHint] = useState('')
  const [listening, setListening] = useState(false)
  const [configOpen, setConfigOpen] = useState(false)
  const [ofertasOpen, setOfertasOpen] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const recognitionRef = useRef<unknown>(null)

  // En celular/tablet, arrancar con el menú lateral colapsado (más espacio para el contenido)
  useEffect(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 820) setCollapsed(true)
  }, [])

  useEffect(() => { if (!user) router.push('/login') }, [user, router])

  // Sincronizar códigos de acceso de clientes al servidor para validación en formulario público
  useEffect(() => {
    if (!clientes.length) return
    const activos = clientes.filter(c => c.situacion === 'Activo' && c.codigo_acceso)
    if (!activos.length) return
    fetch('/api/clientes-acceso', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientes: activos.map(c => ({ id: c.id, codigo: c.codigo, razon_social: c.razon_social, codigo_acceso: c.codigo_acceso })) }),
    }).catch(() => {})
  }, [clientes])

  useEffect(() => {
    if (user && !sessionStorage.getItem('asistente-shown')) {
      setShowAsistente(true)
      sessionStorage.setItem('asistente-shown', '1')
    }
  }, [user])

  useEffect(() => {
    if (showAsistente) setTimeout(() => inputRef.current?.focus(), 100)
  }, [showAsistente])

  const ejecutar = (txt: string) => {
    const clean = txt.trim()
    if (!clean) { setShowAsistente(false); return }
    const match = resolveRoute(clean)
    if (match) {
      // Detectar acción: nuevo / crear / agregar
      const esNuevo = /\b(nuevo|nueva|crear|agregar|registrar)\b/i.test(clean)
      // Extraer término de búsqueda: quitar palabras de acción y palabras clave del módulo
      const stopWords = ['busca', 'buscar', 'ver', 'mostrar', 'muéstrame', 'muestrame',
        'quiero', 'ir', 'abrir', 'el', 'la', 'los', 'las', 'de', 'un', 'una',
        'nuevo', 'nueva', 'crear', 'agregar', 'registrar',
        ...match.label.toLowerCase().split(' '),
        ...(ROUTE_KEYWORDS.find(r => r.href === match.href)?.keywords ?? []),
      ]
      const words = clean.toLowerCase()
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .split(/\s+/)
        .filter(w => w.length > 1 && !stopWords.includes(w))
      const searchTerm = words.join(' ').trim()

      setPending(searchTerm, esNuevo ? 'nuevo' : null)
      setShowAsistente(false)
      setComando('')
      setHint('')
      router.push(match.href)
    } else {
      setHint(`No encontré "${clean}". Intenta: clientes, cotizaciones, pqrs, productos...`)
    }
  }

  const handleComando = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') { setHint(''); return }
    ejecutar(comando)
  }

  const startVoice = () => {
    const SpeechRecognition =
      (window as unknown as Record<string, unknown>).SpeechRecognition ||
      (window as unknown as Record<string, unknown>).webkitSpeechRecognition
    if (!SpeechRecognition) {
      setHint('Tu navegador no soporta reconocimiento de voz. Usa Chrome.')
      return
    }
    const rec = new (SpeechRecognition as new () => {
      lang: string; interimResults: boolean; maxAlternatives: number
      onresult: ((e: { results: { transcript: string }[][] }) => void) | null
      onerror: (() => void) | null
      onend: (() => void) | null
      start: () => void
    })()
    rec.lang = 'es-CO'
    rec.interimResults = false
    rec.maxAlternatives = 1
    rec.onresult = (e) => {
      const texto = e.results[0][0].transcript
      setComando(texto)
      setListening(false)
      setTimeout(() => ejecutar(texto), 300)
    }
    rec.onerror = () => { setListening(false); setHint('Error de micrófono. Intenta de nuevo.') }
    rec.onend = () => setListening(false)
    recognitionRef.current = rec
    setListening(true)
    setHint('')
    rec.start()
  }

  if (!user) return null

  const isAdmin = user.rol.toLowerCase() === 'admin'
  const configModuleIds = ['usuarios', 'email-marketing', 'flujos', 'datos-empresa', 'disenador-correos', 'modulos']
  const menuLabel = (m: { id: string; label: string }) => (idioma === 'en' ? (MENU_EN[m.id] || m.label) : m.label)
  const mainItems = modulos
    .filter(m => m.activo && (m.grupo === 'principal' || !configModuleIds.includes(m.id)))
    .filter(m => m.grupo === 'principal')
    .map(m => ({ href: m.href, icon: m.icon, label: menuLabel(m) }))
  const configItems = isAdmin ? modulos
    .filter(m => m.activo && m.grupo === 'configuracion')
    .map(m => ({ href: m.href, icon: m.icon, label: menuLabel(m) })) : []
  const ofertasItems = modulos
    .filter(m => m.activo && m.grupo === 'ofertas')
    .map(m => ({ href: m.href, icon: m.icon, label: menuLabel(m) }))

  // Grupo colapsable "Ofertas" — se renderiza justo debajo de "Oportunidades".
  const ofertasGroup = ofertasItems.length > 0 ? (
    <>
      <button onClick={() => setOfertasOpen(!ofertasOpen)}
        title={collapsed ? 'Ofertas' : undefined}
        style={{
          display: 'flex', alignItems: 'center', gap: 12,
          padding: collapsed ? '10px 0' : '10px 12px',
          justifyContent: collapsed ? 'center' : 'flex-start',
          borderRadius: 10, border: 'none', cursor: 'pointer',
          background: ofertasOpen ? 'rgba(255,255,255,0.12)' : 'transparent',
          color: ofertasOpen ? '#ffffff' : 'rgba(255,255,255,0.85)',
          fontSize: 14, fontWeight: 600, transition: 'all 0.2s', borderLeft: '3px solid transparent',
        }}>
        <span style={{ fontSize: 18, flexShrink: 0 }}>📄</span>
        {!collapsed && (
          <>
            <span style={{ flex: 1 }}>Ofertas</span>
            <span style={{ fontSize: 10, transition: 'transform 0.2s', transform: ofertasOpen ? 'rotate(180deg)' : 'rotate(0deg)' }}>▼</span>
          </>
        )}
      </button>
      {(ofertasOpen || collapsed) && ofertasItems.map(item => {
        const active = pathname === item.href
        return (
          <button key={item.href} onClick={() => router.push(item.href)}
            title={collapsed ? item.label : undefined}
            style={{
              display: 'flex', alignItems: 'center', gap: 12,
              padding: collapsed ? '8px 0' : '8px 12px 8px 28px',
              justifyContent: collapsed ? 'center' : 'flex-start',
              borderRadius: 8, border: 'none', cursor: 'pointer',
              background: active ? 'rgba(255,255,255,0.2)' : 'transparent',
              color: active ? '#ffffff' : 'rgba(255,255,255,0.7)',
              fontSize: 13, fontWeight: active ? 700 : 500, transition: 'all 0.2s',
              borderLeft: active ? '3px solid #ffffff' : '3px solid transparent',
            }}>
            <span style={{ fontSize: 16, flexShrink: 0 }}>{item.icon}</span>
            {!collapsed && <span>{item.label}</span>}
          </button>
        )
      })}
    </>
  ) : null

  const sideW = collapsed ? 64 : 240

  return (
    <div style={{ display: 'flex', minHeight: '100vh', width: '100%', maxWidth: '100vw', overflowX: 'hidden', background: '#1e3a8a' }}>

      {/* Asistente de bienvenida */}
      {showAsistente && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(0,0,0,0.75)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ background: '#0f1b3d', border: '1px solid rgba(255,255,255,0.15)', borderRadius: 16, padding: 36, width: 480, boxShadow: '0 24px 60px rgba(0,0,0,0.5)' }}>
            <p style={{ color: 'rgba(255,255,255,0.7)', fontSize: 12, marginBottom: 8 }}>Hola, {user.nombre} 👋</p>
            <h2 style={{ color: '#ffffff', fontSize: 22, fontWeight: 800, marginBottom: 24 }}>¿Qué deseas hacer?</h2>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                ref={inputRef}
                value={comando}
                onChange={e => { setComando(e.target.value); setHint('') }}
                onKeyDown={handleComando}
                placeholder="Escribe o usa el micrófono..."
                style={{ flex: 1, padding: '12px 16px', borderRadius: 10, background: 'rgba(255,255,255,0.1)', border: '1px solid rgba(255,255,255,0.2)', color: '#ffffff', fontSize: 15, outline: 'none' }}
              />
              <button
                onClick={startVoice}
                title={listening ? 'Escuchando...' : 'Hablar'}
                style={{
                  padding: '0 18px', borderRadius: 10, border: '1px solid rgba(255,255,255,0.2)', cursor: 'pointer', fontSize: 22,
                  background: listening ? 'rgba(239,68,68,0.3)' : 'rgba(34,197,94,0.2)',
                  color: listening ? '#fca5a5' : '#86efac',
                  animation: listening ? 'pulse 1s infinite' : 'none',
                  transition: 'all 0.2s',
                }}
              >
                {listening ? '⏹' : '🎤'}
              </button>
            </div>
            {listening && <p style={{ color: '#86efac', fontSize: 12, marginTop: 8 }}>🔴 Escuchando... habla ahora</p>}
            {hint && <p style={{ color: '#fca5a5', fontSize: 12, marginTop: 8 }}>{hint}</p>}
            <p style={{ color: 'rgba(255,255,255,0.5)', fontSize: 11, marginTop: 12 }}>
              Ejemplos: "clientes", "cotizaciones", "pqrs" · Enter vacío → menú normal
            </p>
          </div>
        </div>
      )}
      {/* Sidebar vTiger style */}
      <aside style={{
        width: sideW, transition: 'width 0.3s ease', flexShrink: 0,
        background: '#0f1b3d',
        borderRight: '1px solid rgba(255,255,255,0.1)',
        display: 'flex', flexDirection: 'column', overflow: 'hidden',
      }}>
        {/* Header */}
        <div style={{ padding: collapsed ? '12px 8px' : '12px', borderBottom: '1px solid rgba(255,255,255,0.15)' }}>
          {/* Botón colapsar/expandir — siempre visible */}
          <div style={{ display: 'flex', justifyContent: collapsed ? 'center' : 'flex-end' }}>
            <button onClick={() => setCollapsed(!collapsed)} title={collapsed ? 'Abrir menú' : 'Cerrar menú'}
              style={{ background: '#1e3a8a', border: '2px solid #1e3a8a', color: '#ffffff', cursor: 'pointer', fontSize: 18, fontWeight: 800, width: 40, height: 40, borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, boxShadow: '0 2px 6px rgba(0,0,0,0.2)' }}>
              {collapsed ? '☰' : '✕'}
            </button>
          </div>
          {!collapsed && (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, marginTop: 8 }}>
              <img src="/logo-norton.jpeg" alt="Norton" style={{ width: 190, height: 84, borderRadius: 12, objectFit: 'contain', background: '#ffffff', padding: 8 }} />
              <div style={{ textAlign: 'center' }}>
                <p style={{ color: '#ffffff', fontWeight: 800, fontSize: 16, lineHeight: 1.2, margin: 0 }}>GRUPO GTM LATAM</p>
                <p style={{ color: '#000000', fontWeight: 900, fontSize: 12, letterSpacing: 0.5, margin: '5px auto 0', background: '#ffffff', display: 'inline-block', padding: '2px 12px', borderRadius: 6 }}>CRM COMERCIAL</p>
              </div>
            </div>
          )}
        </div>

        {/* Navigation */}
        <nav style={{ flex: 1, padding: '12px 8px', display: 'flex', flexDirection: 'column', gap: 2, overflow: 'auto' }}>
          {/* Selector de país GLOBAL (primer ítem) — solo usuarios GLOBAL. Filtra TODOS los módulos. */}
          {usuarioGlobal && !collapsed && (
            <div style={{ marginBottom: 10, padding: '8px 10px', background: 'rgba(255,255,255,0.08)', borderRadius: 10, border: '1px solid rgba(255,255,255,0.18)' }}>
              <label style={{ display: 'block', color: '#ffffff', fontSize: 10, fontWeight: 900, letterSpacing: 0.5, marginBottom: 4 }}>🌎 {idioma === 'en' ? 'VIEWING COUNTRY' : 'PAÍS QUE ESTOY VIENDO'}</label>
              <select value={paisFiltro} onChange={e => setPaisFiltro(e.target.value)}
                style={{ width: '100%', padding: '8px 10px', borderRadius: 8, background: '#1e3a8a', border: '1px solid #60a5fa', color: '#ffffff', fontSize: 13, fontWeight: 800, cursor: 'pointer', outline: 'none' }}>
                <option value="" style={{ color: '#ffffff', background: '#1e3a8a' }}>🌎 {idioma === 'en' ? 'All countries' : 'Todos los países'}</option>
                {PAISES_ACTIVOS.map(p => <option key={p.codigo} value={p.codigo} style={{ color: '#ffffff', background: '#1e3a8a' }}>{p.bandera} {p.nombre}</option>)}
              </select>
              {paisFiltro && <p style={{ color: '#ffffff', fontSize: 10, fontWeight: 900, margin: '5px 0 0' }}>Viendo solo: {etiquetaPais(paisFiltro)}</p>}
            </div>
          )}
          {usuarioGlobal && collapsed && (
            <button title={paisFiltro ? etiquetaPais(paisFiltro) : (idioma === 'en' ? 'All countries' : 'Todos los países')} onClick={() => setCollapsed(false)}
              style={{ marginBottom: 8, padding: '8px 0', borderRadius: 8, background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.18)', color: '#fff', fontSize: 18, cursor: 'pointer' }}>🌎</button>
          )}
          {/* ── Acceso Consolidado LATAM — SOLO usuarios GLOBAL (Dirección/HQ). Isla aislada, solo lectura. ── */}
          {usuarioGlobal && (() => {
            const active = pathname === '/consolidado'
            return (
              <button onClick={() => router.push('/consolidado')}
                title={collapsed ? 'Consolidado LATAM' : undefined}
                style={{
                  display: 'flex', alignItems: 'center', gap: 12,
                  padding: collapsed ? '10px 0' : '10px 12px',
                  justifyContent: collapsed ? 'center' : 'flex-start',
                  borderRadius: 10, border: 'none', cursor: 'pointer', marginBottom: 2,
                  background: active ? 'rgba(16,185,129,0.25)' : 'rgba(16,185,129,0.10)',
                  color: active ? '#ffffff' : '#a7f3d0',
                  fontSize: 14, fontWeight: active ? 800 : 700, transition: 'all 0.2s',
                  borderLeft: active ? '3px solid #34d399' : '3px solid transparent',
                }}>
                <span style={{ fontSize: 18, flexShrink: 0 }}>🌎</span>
                {!collapsed && <span>{idioma === 'en' ? 'LATAM Overview' : 'Consolidado LATAM'}</span>}
              </button>
            )
          })()}
          {mainItems.map(item => {
            const active = pathname === item.href
            return (
              <Fragment key={item.href}>
              <button onClick={() => router.push(item.href)}
                title={collapsed ? item.label : undefined}
                style={{
                  display: 'flex', alignItems: 'center', gap: 12,
                  padding: collapsed ? '10px 0' : '10px 12px',
                  justifyContent: collapsed ? 'center' : 'flex-start',
                  borderRadius: 10, border: 'none', cursor: 'pointer',
                  background: active ? 'rgba(255,255,255,0.2)' : 'transparent',
                  color: active ? '#ffffff' : 'rgba(255,255,255,0.85)',
                  fontSize: 14, fontWeight: active ? 700 : 500,
                  transition: 'all 0.2s',
                  borderLeft: active ? '3px solid #ffffff' : '3px solid transparent',
                }}>
                <span style={{ fontSize: 18, flexShrink: 0 }}>{item.icon}</span>
                {!collapsed && (item.href.startsWith('/control-proyectos')
                  ? (
                    <span style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <b className="cp-menu-label" style={{ color: '#f97316' }}>{item.label}</b>
                      {item.href === '/control-proyectos' && <span className="cp-menu-badge" style={{ fontSize: 9, fontWeight: 800, color: '#ffffff', background: '#ea580c', padding: '1px 5px', borderRadius: 6, letterSpacing: 0.3, whiteSpace: 'nowrap' }}>🚧 EN OBRA</span>}
                    </span>
                  )
                  : <span>{item.label}</span>)}
              </button>
              {item.href === '/seguimiento-oferta' && ofertasGroup}
              </Fragment>
            )
          })}

          {/* Separador + Configuración */}
          {configItems.length > 0 && (
            <>
              <div style={{ height: 1, background: 'rgba(255,255,255,0.1)', margin: '8px 4px' }} />
              <button onClick={() => setConfigOpen(!configOpen)}
                title={collapsed ? (idioma === 'en' ? 'Administration / Settings' : 'Administración / Configuración') : undefined}
                style={{
                  display: 'flex', alignItems: 'center', gap: 12,
                  padding: collapsed ? '10px 0' : '10px 12px',
                  justifyContent: collapsed ? 'center' : 'flex-start',
                  borderRadius: 10, border: 'none', cursor: 'pointer',
                  background: configOpen ? 'rgba(139,92,246,0.15)' : 'transparent',
                  color: configOpen ? '#a78bfa' : 'rgba(255,255,255,0.6)',
                  fontSize: 14, fontWeight: 600,
                  transition: 'all 0.2s',
                  borderLeft: '3px solid transparent',
                }}>
                <span style={{ fontSize: 18, flexShrink: 0 }}>⚙️</span>
                {!collapsed && (
                  <>
                    <span style={{ flex: 1 }}>{idioma === 'en' ? 'Administration / Settings' : 'Administración / Configuración'}</span>
                    <span style={{ fontSize: 10, transition: 'transform 0.2s', transform: configOpen ? 'rotate(180deg)' : 'rotate(0deg)' }}>▼</span>
                  </>
                )}
              </button>
              {(configOpen || collapsed) && configItems.map(item => {
                const active = pathname === item.href
                return (
                  <button key={item.href} onClick={() => router.push(item.href)}
                    title={collapsed ? item.label : undefined}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 12,
                      padding: collapsed ? '8px 0' : '8px 12px 8px 28px',
                      justifyContent: collapsed ? 'center' : 'flex-start',
                      borderRadius: 8, border: 'none', cursor: 'pointer',
                      background: active ? 'rgba(139,92,246,0.2)' : 'transparent',
                      color: active ? '#a78bfa' : 'rgba(255,255,255,0.7)',
                      fontSize: 13, fontWeight: active ? 700 : 500,
                      transition: 'all 0.2s',
                      borderLeft: active ? '3px solid #a78bfa' : '3px solid transparent',
                    }}>
                    <span style={{ fontSize: 16, flexShrink: 0 }}>{item.icon}</span>
                    {!collapsed && <span>{item.label}</span>}
                  </button>
                )
              })}
            </>
          )}
        </nav>

      </aside>

      {/* Main content */}
      <main style={{ flex: 1, minWidth: 0, padding: 24, overflow: 'auto' }}>
        {/* Top bar */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, padding: '10px 16px', background: 'rgba(255,255,255,0.08)', borderRadius: 12, border: '1px solid rgba(255,255,255,0.15)', position: 'relative' }}>
          <div />
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, position: 'absolute', left: '50%', transform: 'translateX(-50%)' }}>
            <div style={{ width: 36, height: 36, borderRadius: '50%', background: 'rgba(255,255,255,0.2)', border: '2px solid rgba(255,255,255,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#ffffff', fontWeight: 900, fontSize: 14 }}>
              {user.nombre[0]}{user.apellido[0]}
            </div>
            <div>
              <p style={{ color: '#ffffff', fontSize: 15, fontWeight: 900, margin: 0 }}>{user.nombre} {user.apellido}</p>
              <p style={{ color: 'rgba(255,255,255,0.85)', fontSize: 12, fontWeight: 700, margin: 0 }}>{user.rol}</p>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {/* Selector de idioma */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, background: 'rgba(255,255,255,0.12)', borderRadius: 8, padding: 4 }}>
              <button onClick={() => setIdioma('es')} title="Español"
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 5,
                  padding: '4px 8px', borderRadius: 6, cursor: 'pointer', lineHeight: 1,
                  border: idioma === 'es' ? '2px solid #ffffff' : '2px solid transparent',
                  background: idioma === 'es' ? 'rgba(255,255,255,0.25)' : 'transparent',
                  opacity: idioma === 'es' ? 1 : 0.7,
                }}>
                <span style={{ fontSize: 16 }}>🇪🇸</span>
                <span style={{ fontSize: 12, fontWeight: 800, color: '#ffffff', letterSpacing: 0.5 }}>ES</span>
              </button>
              <button onClick={() => setIdioma('en')} title="English"
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: 5,
                  padding: '4px 8px', borderRadius: 6, cursor: 'pointer', lineHeight: 1,
                  border: idioma === 'en' ? '2px solid #ffffff' : '2px solid transparent',
                  background: idioma === 'en' ? 'rgba(255,255,255,0.25)' : 'transparent',
                  opacity: idioma === 'en' ? 1 : 0.7,
                }}>
                <span style={{ fontSize: 16 }}>🇺🇸</span>
                <span style={{ fontSize: 12, fontWeight: 800, color: '#ffffff', letterSpacing: 0.5 }}>EN</span>
              </button>
            </div>
            {pathname !== '/dashboard' && (
              <button onClick={() => router.push('/dashboard')}
                style={{
                  padding: '8px 20px', borderRadius: 8,
                  background: '#1d4ed8', border: '1px solid #2563eb',
                  color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer',
                }}>
                {idioma === 'en' ? 'Main Menu' : 'Menú Principal'}
              </button>
            )}
            <button onClick={() => {
              if (confirm(idioma === 'en' ? 'Log out?' : '¿Cerrar sesión?')) {
                // Solo Jose David (HQ) vuelve a la Torre de Control; los demás, logout normal (/login).
                const esJoseDavid = user?.usuario === 'directorlatam' || /jose\s*david/i.test(user?.nombre || '')
                logout()
                if (esJoseDavid) window.location.href = 'https://gtm-hq.vercel.app'
                else router.push('/login')
              }
            }}
              style={{
                padding: '8px 20px', borderRadius: 8,
                background: '#b91c1c', border: '1px solid #dc2626',
                color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer',
              }}>
              {idioma === 'en' ? 'Log Out' : 'Cerrar Sesión'}
            </button>
          </div>
        </div>
        {children}
      </main>
      <AsistenteVoz />
      <AutoUpdate />
    </div>
  )
}

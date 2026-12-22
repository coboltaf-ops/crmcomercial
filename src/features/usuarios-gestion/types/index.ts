export interface PermisoModulo {
  modulo: string
  leer: boolean
  crear?: boolean
  editar: boolean
  eliminar: boolean
}

export interface Usuario {
  id: string
  nombre: string
  apellido: string
  usuario: string
  clave: string
  clave_visible?: string
  correo: string
  /** Celular con indicativo país para notificaciones por WhatsApp (ej. +57 300...). */
  celular?: string
  rol: string
  /** País del usuario. 'GLOBAL' = HQ/Admin, ve todos los países. */
  pais: string
  situacion: string
  permisos: PermisoModulo[]
}

export const MODULOS_CRM = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'clientes', label: 'Empresas' },
  { id: 'contactos', label: 'Contactos' },
  { id: 'oportunidades', label: 'Oportunidades' },
  { id: 'repositorio-oportunidades-perdidas', label: 'Repositorio Oportunidades Perdidas' },
  { id: 'seguimiento-oferta', label: 'Seguimiento Oferta' },
  { id: 'proyectos', label: 'Proyectos' },
  { id: 'control-proyectos', label: 'Control de Proyectos' },
  { id: 'proveedores', label: 'Proveedores' },
  { id: 'productos', label: 'Lista de Productos' },
  { id: 'cotizaciones', label: 'Cotizaciones' },
  { id: 'prospectos', label: 'Prospectos' },
  { id: 'pqrs', label: 'PQRS' },
  { id: 'tareas', label: 'Tareas' },
  { id: 'referencias', label: 'Tablas de Referencias' },
  { id: 'factores-monedas', label: 'Factores Conversión Monedas' },
]

export const ROLES = ['Admin', 'Dirección LATAM', 'Ventas', 'Soporte', 'Gerencia']

// Roles con acceso a las vistas privadas de Dirección (p.ej. Gráficos Consolidados
// multipaís). Asignar «Dirección LATAM» a David y a quien deba navegar TODO, incluidos
// los gráficos privados. (Debe ir junto con país = GLOBAL para ver todos los países.)
export const ROLES_DIRECCION = ['Dirección LATAM', 'Direccion LATAM']

export const PERMISOS_DEFAULT: Record<string, PermisoModulo[]> = {
  Admin: MODULOS_CRM.map(m => ({ modulo: m.id, leer: true, crear: true, editar: true, eliminar: true })),
  // Dirección LATAM = acceso total (como Admin): navega TODO + ve las vistas privadas.
  'Dirección LATAM': MODULOS_CRM.map(m => ({ modulo: m.id, leer: true, crear: true, editar: true, eliminar: true })),
  Ventas: MODULOS_CRM.map(m => ({ modulo: m.id, leer: true, crear: ['clientes', 'contactos', 'oportunidades', 'cotizaciones', 'prospectos'].includes(m.id), editar: ['clientes', 'contactos', 'oportunidades', 'cotizaciones', 'prospectos'].includes(m.id), eliminar: false })),
  Soporte: MODULOS_CRM.map(m => ({ modulo: m.id, leer: true, crear: m.id === 'pqrs', editar: m.id === 'pqrs', eliminar: false })),
  Gerencia: MODULOS_CRM.map(m => ({ modulo: m.id, leer: true, crear: false, editar: false, eliminar: false })),
}

export const ESTADOS_CONFIG: Record<string, { bg: string; color: string; border: string }> = {
  Activo: { bg: 'rgba(34,197,94,0.2)', color: '#86efac', border: '1px solid rgba(34,197,94,0.3)' },
  Inactivo: { bg: 'rgba(245,158,11,0.2)', color: '#fcd34d', border: '1px solid rgba(245,158,11,0.3)' },
  Bloqueado: { bg: 'rgba(239,68,68,0.2)', color: '#fca5a5', border: '1px solid rgba(239,68,68,0.3)' },
}

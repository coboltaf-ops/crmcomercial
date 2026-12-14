// Formato de números multipaís (fuente de verdad: paises.ts).
//   Colombia → es-CO → 1.000.000,50 (punto miles, coma decimal)
//   Perú     → es-PE → 1,000,000.50 (coma miles, punto decimal)
//   Ecuador  → es-EC → 1.000.000,50
//
// Cada página fija el locale una vez por render con setMonedaLocale(paisUsuario)
// (mismo patrón que el símbolo de moneda). Los helpers leen ese locale activo.
import { localeMoneda } from './paises'

let _locale = 'es-CO' // default = país del CRM (se reemplaza en cada página)

/** Fija el locale de formato según el país del usuario/vista. Llamar en el render. */
export function setMonedaLocale(pais: string | undefined | null) {
  _locale = localeMoneda(pais)
}
/** Locale de formato actualmente activo. */
export function getMonedaLocale() {
  return _locale
}

/**
 * Locale de formato SEGÚN LA MONEDA del dato (no según el país del usuario).
 * Cada moneda se muestra SIEMPRE con su propia máscara de miles, en cualquier país:
 *   Dólares (US$) → en-US → 12,500,000,000
 *   Euros (Euro)  → de-DE → 12.500.000.000
 *   Soles (S/)    → es-PE → 12,500,000,000
 *   Pesos (COP)   → es-CO → 12.500.000.000
 */
export function localeDeMoneda(tipo?: string): string {
  switch ((tipo || '').toLowerCase()) {
    case 'dólares': case 'dolares': case 'dólar': case 'dolar': case 'usd': case 'us$':
      return 'en-US'
    case 'euros': case 'euro': case 'eur': case '€':
      return 'de-DE'
    case 'soles': case 'sol': case 'pen': case 's/':
      return 'es-PE'
    default: // pesos colombianos / cop / $
      return 'es-CO'
  }
}

export function fmtMoney(n: number, tipoMoneda?: string) {
  // Montos SIN decimales. Si se pasa `tipoMoneda`, la máscara de miles sale de la
  // MONEDA del dato (igual en todo país). Si no, usa el país activo (para totales
  // de monedas mezcladas, p. ej. el dashboard).
  const loc = tipoMoneda ? localeDeMoneda(tipoMoneda) : _locale
  return Math.round(n || 0).toLocaleString(loc, { minimumFractionDigits: 0, maximumFractionDigits: 0 })
}

/** Monto COMPLETO (símbolo + número) con el formato de SU moneda, sin decimales.
 *  Úsalo para montos de un registro con `tipo_moneda` (ej. "US$ 12,500,000,000"). */
export function fmtMonto(n: number | null | undefined, tipoMoneda?: string): string {
  return monedaSimbolo(tipoMoneda) + fmtMoney(Number(n) || 0, tipoMoneda)
}

/** Entero (cantidades/unidades) con separador de miles según el país activo. */
export function fmtInt(n: number) {
  return (n || 0).toLocaleString(_locale, { minimumFractionDigits: 0, maximumFractionDigits: 0 })
}

// Prefijo de moneda que va ANTES del valor (ej. "COP 1,000.00", "US$ 50.00", "Euro 30.00").
export function monedaSimbolo(tipo?: string): string {
  switch ((tipo || '').toLowerCase()) {
    case 'dólares':
    case 'dolares':
    case 'dólar':
    case 'dolar':
    case 'usd':
    case 'us$':
      return 'US$ '
    case 'euros':
    case 'euro':
    case 'eur':
    case '€':
      return 'Euro '
    case 'soles':
    case 'sol':
    case 'pen':
    case 's/':
      return 'S/ '
    case 'pesos colombianos':
    case 'pesos':
    case 'peso':
    case 'cop':
    case '$':
      return 'COP '
    default:
      return 'COP '
  }
}

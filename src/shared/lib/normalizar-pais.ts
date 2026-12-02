/**
 * Normaliza los campos de país (pais, pais_ubicacion, scopePais, etc.) a su
 * forma canónica, para que la bandera y los filtros siempre hagan match.
 *
 * Ejemplos: "PERU", "perú", "PERÚ" → "Perú" · "COLOMBIA" → "Colombia".
 * Solo toca campos cuyo NOMBRE contiene "pais" y cuyo VALOR es un país
 * conocido; cualquier otro valor se deja intacto (cero riesgo).
 */

const PAIS_CANONICO: Record<string, string> = {
  peru: "Perú",
  colombia: "Colombia",
  ecuador: "Ecuador",
};

function normKey(k: string): string {
  return k
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[_\-]+/g, " ")
    .trim()
    .toLowerCase();
}

function normValor(v: string): string {
  return v
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLowerCase();
}

function esCampoPais(key: string): boolean {
  return normKey(key).includes("pais");
}

export function normalizarPaises<T>(valor: T): T {
  if (Array.isArray(valor)) {
    return valor.map((v) => normalizarPaises(v)) as unknown as T;
  }
  if (valor && typeof valor === "object") {
    const o = valor as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(o)) {
      const v = o[k];
      if (typeof v === "string" && esCampoPais(k)) {
        const canon = PAIS_CANONICO[normValor(v)];
        out[k] = canon ?? v;
      } else {
        out[k] = normalizarPaises(v);
      }
    }
    return out as unknown as T;
  }
  return valor;
}

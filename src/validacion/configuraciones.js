// Validación de las configuraciones de variantes (config/variantes.json)
// Responsable: Moyota Martínez Leo Joel
//
// Reglas que debe cumplir el archivo de configuración y cada variante:
//  R1. Cada variante define una lista de módulos no vacía.
//  R2. Cada variante incluye todos los módulos obligatorios del modelo.
//  R3. Solo se usan módulos que existen en el catálogo de la base de código.
//  R4. Ningún módulo se repite dentro de una variante.
//  R5. Se respetan las dependencias del modelo de características
//      (exportacion requiere reportes, porque su botón está en la pantalla Reportes).
//  R6. No hay dos variantes con exactamente los mismos módulos
//      (dos variantes iguales no aportan variabilidad).
//  R7. Los nombres de variante son claves en minúsculas, sin espacios,
//      porque se escriben en la variable de entorno VARIANTE.

const DEPENDENCIAS = {
  exportacion: ['reportes']
};

function validarVariante(nombre, variante, catalogo, obligatorios) {
  const errores = [];

  if (!/^[a-z0-9_-]+$/.test(nombre)) {
    errores.push(`[${nombre}] R7: el nombre debe estar en minúsculas y sin espacios`);
  }

  const modulos = variante && Array.isArray(variante.modulos) ? variante.modulos : null;
  if (!modulos || modulos.length === 0) {
    errores.push(`[${nombre}] R1: no define una lista de módulos`);
    return errores;
  }

  for (const obligatorio of obligatorios) {
    if (!modulos.includes(obligatorio)) {
      errores.push(`[${nombre}] R2: falta el módulo obligatorio "${obligatorio}"`);
    }
  }

  for (const modulo of modulos) {
    if (!Object.hasOwn(catalogo, modulo)) {
      errores.push(`[${nombre}] R3: el módulo "${modulo}" no existe en el catálogo`);
    }
  }

  const repetidos = new Set(modulos.filter((m, i) => modulos.indexOf(m) !== i));
  for (const modulo of repetidos) {
    errores.push(`[${nombre}] R4: el módulo "${modulo}" está repetido`);
  }

  for (const [modulo, requiere] of Object.entries(DEPENDENCIAS)) {
    if (!modulos.includes(modulo)) continue;
    for (const r of requiere) {
      if (!modulos.includes(r)) {
        errores.push(`[${nombre}] R5: "${modulo}" requiere el módulo "${r}"`);
      }
    }
  }

  return errores;
}

function validarConfiguracion(config, catalogo, obligatorios) {
  if (!config || typeof config !== 'object' || Array.isArray(config)) {
    return ['La configuración debe ser un objeto { variante: { modulos: [...] } }'];
  }
  const nombres = Object.keys(config);
  if (nombres.length === 0) return ['No hay variantes definidas'];

  const errores = nombres.flatMap((n) => validarVariante(n, config[n], catalogo, obligatorios));

  const firmas = new Map();
  for (const n of nombres) {
    if (!Array.isArray(config[n]?.modulos)) continue;
    const firma = [...config[n].modulos].sort().join(',');
    if (firmas.has(firma)) {
      errores.push(`R6: las variantes "${firmas.get(firma)}" y "${n}" tienen los mismos módulos`);
    } else {
      firmas.set(firma, n);
    }
  }
  return errores;
}

module.exports = { validarVariante, validarConfiguracion, DEPENDENCIAS };

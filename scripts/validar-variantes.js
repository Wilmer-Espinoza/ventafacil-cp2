// Validación automatizada de configuraciones, variantes y reutilización
// Responsable: Moyota Martínez Leo Joel
//
// Uso:
//   npm run validar:variantes
//   npm run validar:variantes -- --json=output/validacion-variantes.json
//
// Etapas:
//   1. Reglas R1-R7 sobre config/variantes.json.
//   2. Reutilización: una sola base de código, sin carpetas duplicadas por variante.
//   3. Arranque real de cada variante con VARIANTE=<nombre> (node src/server.js)
//      y consulta de su API, incluida una venta con código de descuento.
//   4. Una variante inexistente debe impedir el arranque.
// Si alguna comprobación falla, el proceso termina con código 1 y el paso de
// GitHub Actions queda en rojo, por lo que no se construye ni se despliega.

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { CATALOGO, OBLIGATORIOS, OPCIONALES } = require('../src/app');
const { validarConfiguracion } = require('../src/validacion/configuraciones');

const raiz = path.join(__dirname, '..');
const RUTA_CONFIG = path.join(raiz, 'config', 'variantes.json');
const arg = (n) => (process.argv.find((a) => a.startsWith(`--${n}=`)) || '').split('=')[1];

const informe = { fecha: new Date().toISOString(), reglas: [], reutilizacion: {}, variantes: [], arranqueInvalido: null };
let fallos = 0;
const ok = (m) => console.log(`  OK    ${m}`);
const mal = (m) => { console.log(`  FALLA ${m}`); fallos++; };

// ---------- 1. Reglas de configuración ----------
console.log('\n[1/4] Reglas de configuración (config/variantes.json)');
let config = null;
try {
  config = JSON.parse(fs.readFileSync(RUTA_CONFIG, 'utf8'));
} catch (e) {
  mal(`no se pudo leer config/variantes.json: ${e.message}`);
}
const errores = config ? validarConfiguracion(config, CATALOGO, OBLIGATORIOS) : ['configuración ilegible'];
informe.reglas = errores;
if (config && errores.length === 0) ok(`${Object.keys(config).length} variantes cumplen las reglas R1-R7`);
else if (config) errores.forEach(mal);

// ---------- 2. Reutilización ----------
console.log('\n[2/4] Reutilización de código');
const duplicadas = fs.readdirSync(raiz, { withFileTypes: true })
  .filter((d) => d.isDirectory() && /^(src[-_].+|basica|premium|variante.*)$/i.test(d.name))
  .map((d) => d.name);
if (duplicadas.length) mal(`carpetas duplicadas por variante: ${duplicadas.join(', ')}`);
else ok('existe una sola carpeta src/ para todas las variantes');

const archivos = fs.readdirSync(path.join(raiz, 'src', 'modulos')).filter((f) => f.endsWith('.js'));
const fuera = archivos.filter((f) => !CATALOGO[path.basename(f, '.js')]);
if (fuera.length) mal(`archivos de módulos fuera del catálogo: ${fuera.join(', ')}`);
else ok(`${archivos.length} archivos en src/modulos/, uno por característica`);

const nombres = config ? Object.keys(config) : [];
const uso = Object.keys(CATALOGO).map((m) => ({
  modulo: m,
  tipo: OBLIGATORIOS.includes(m) ? 'obligatorio' : 'opcional',
  variantes: nombres.filter((n) => (config[n].modulos || []).includes(m))
}));
const comunes = uso.filter((u) => nombres.length && u.variantes.length === nombres.length).length;
informe.reutilizacion = { carpetasDuplicadas: duplicadas, archivosModulos: archivos.length, modulosComunes: comunes, uso };
ok(`${comunes} de ${archivos.length} módulos son comunes a todas las variantes; el resto se activa por configuración`);
console.log('        Módulo        Tipo         ' + nombres.map((n) => n.padEnd(9)).join(''));
uso.forEach((u) => console.log(`        ${u.modulo.padEnd(14)}${u.tipo.padEnd(13)}` +
  nombres.map((n) => (u.variantes.includes(n) ? 'sí' : '—').padEnd(9)).join('')));

// ---------- 3 y 4. Arranque real de cada variante ----------
function arrancar(variante) {
  return new Promise((resolve) => {
    const hijo = spawn(process.execPath, ['src/server.js'], {
      cwd: raiz,
      env: { ...process.env, VARIANTE: variante, HOST: '127.0.0.1', PORT: '0' },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let salida = '';
    const listo = (d) => {
      salida += d;
      const m = salida.match(/http:\/\/127\.0\.0\.1:(\d+)/);
      if (m) resolve({ hijo, base: `http://127.0.0.1:${m[1]}` });
    };
    hijo.stdout.on('data', listo);
    hijo.stderr.on('data', (d) => { salida += d; });
    hijo.on('exit', (codigo) => resolve({ hijo: null, codigo, salida }));
  });
}

async function comprobarVariante(nombre) {
  const modulos = config[nombre].modulos;
  const r = { variante: nombre, modulos, comprobaciones: [] };
  const registrar = (descripcion, esperado, obtenido) => {
    const paso = String(esperado) === String(obtenido);
    r.comprobaciones.push({ descripcion, esperado, obtenido, paso });
    (paso ? ok : mal)(`${descripcion}: esperado ${esperado}, obtenido ${obtenido}`);
  };
  console.log(`\n  VARIANTE=${nombre}`);
  const { hijo, base, codigo } = await arrancar(nombre);
  if (!hijo) { mal(`el servidor no arrancó (código ${codigo})`); return r; }
  try {
    const info = await (await fetch(`${base}/api/info`)).json();
    registrar('/api/info: variante', nombre, info.variante);
    registrar('/api/info: módulos activos', modulos.join(','), info.modulosActivos.join(','));

    const login = await fetch(`${base}/api/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usuario: 'admin', clave: 'admin123' })
    });
    registrar('auth: inicio de sesión', 200, login.status);
    const { token } = await login.json();
    const h = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

    for (const m of [...OBLIGATORIOS, ...OPCIONALES]) {
      const ruta = (CATALOGO[m].rutas.find((x) => x.metodo === 'GET') || {}).ruta;
      if (!ruta) continue;
      const res = await fetch(base + ruta, { headers: h });
      await res.text();
      registrar(`${m}: GET ${ruta}`, modulos.includes(m) ? 200 : 404, res.status);
    }

    // Misma venta (4 x Arroz $1,25 = $5,00) con el código BIENVENIDA10
    const venta = await (await fetch(`${base}/api/ventas`, {
      method: 'POST', headers: h,
      body: JSON.stringify({ clienteId: 2, items: [{ productoId: 1, cantidad: 4 }], codigoDescuento: 'BIENVENIDA10' })
    })).json();
    const aplica = modulos.includes('descuentos');
    registrar('venta $5,00 + BIENVENIDA10: descuento', aplica ? 0.5 : 0, venta.descuento);
    registrar('venta $5,00 + BIENVENIDA10: total', aplica ? 5.18 : 5.75, venta.total);
  } finally {
    hijo.kill();
  }
  return r;
}

(async () => {
  console.log('\n[3/4] Arranque y funcionamiento de cada variante');
  if (errores.length) {
    mal('se omite porque la configuración no es válida');
  } else {
    for (const n of nombres) informe.variantes.push(await comprobarVariante(n));
  }

  console.log('\n[4/4] Variante inexistente');
  const invalido = await arrancar('empresarial');
  if (invalido.hijo) { invalido.hijo.kill(); mal('VARIANTE=empresarial arrancó y no debía'); }
  else ok(`VARIANTE=empresarial no arranca (código de salida ${invalido.codigo})`);
  informe.arranqueInvalido = invalido.hijo ? 'arrancó' : `detenido con código ${invalido.codigo}`;

  const salida = arg('json');
  if (salida) {
    const destino = path.resolve(raiz, salida);
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    fs.writeFileSync(destino, JSON.stringify({ ...informe, fallos }, null, 2));
    console.log(`\nInforme guardado en ${salida}`);
  }
  console.log(fallos ? `\nVALIDACIÓN FALLIDA: ${fallos} comprobación(es) con error` : '\nVALIDACIÓN DE VARIANTES SUPERADA');
  process.exitCode = fallos ? 1 : 0;
})();

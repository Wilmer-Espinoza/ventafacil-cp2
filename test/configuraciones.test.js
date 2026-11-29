// Pruebas automatizadas de la validación de configuraciones
// Responsable: Moyota Martínez Leo Joel
// (Las pruebas de rutas por variante están en test/variantes.test.js, de Gabriel.)
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const { crearApp, CATALOGO, OBLIGATORIOS } = require('../src/app');
const { validarConfiguracion } = require('../src/validacion/configuraciones');
const { reiniciarDB } = require('../src/datos');
const variantes = require('../config/variantes.json');

const validar = (config) => validarConfiguracion(config, CATALOGO, OBLIGATORIOS);

test('config/variantes.json cumple las reglas R1-R7', () => {
  assert.deepEqual(validar(variantes), []);
});

test('rechaza una variante sin un módulo obligatorio', () => {
  const errores = validar({ basica: { modulos: ['auth', 'productos', 'clientes'] } });
  assert.ok(errores.some((e) => e.includes('R2') && e.includes('ventas')));
});

test('rechaza módulos inexistentes, repetidos y dependencias incumplidas', () => {
  const errores = validar({ prueba: { modulos: [...OBLIGATORIOS, 'facturacion', 'ventas', 'exportacion'] } });
  assert.ok(errores.some((e) => e.includes('R3') && e.includes('facturacion')));
  assert.ok(errores.some((e) => e.includes('R4') && e.includes('ventas')));
  assert.ok(errores.some((e) => e.includes('R5') && e.includes('reportes')));
});

test('rechaza variantes idénticas y nombres inválidos', () => {
  const errores = validar({
    basica: { modulos: [...OBLIGATORIOS] },
    'Basica 2': { modulos: [...OBLIGATORIOS] }
  });
  assert.ok(errores.some((e) => e.includes('R6')));
  assert.ok(errores.some((e) => e.includes('R7')));
});

test('el mismo código de descuento solo se aplica en Premium', async () => {
  const totales = {};
  for (const nombre of ['basica', 'premium']) {
    reiniciarDB();
    const servidor = http.createServer(crearApp({ modulos: variantes[nombre].modulos, nombreVariante: nombre }));
    servidor.listen(0, '127.0.0.1');
    await once(servidor, 'listening');
    const base = `http://127.0.0.1:${servidor.address().port}`;
    try {
      const { token } = await (await fetch(`${base}/api/login`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ usuario: 'admin', clave: 'admin123' })
      })).json();
      const venta = await (await fetch(`${base}/api/ventas`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ clienteId: 2, items: [{ productoId: 1, cantidad: 4 }], codigoDescuento: 'BIENVENIDA10' })
      })).json();
      totales[nombre] = venta.total;
    } finally {
      await new Promise((resolve) => { servidor.close(resolve); servidor.closeAllConnections(); });
    }
  }
  assert.equal(totales.basica, 5.75);   // $5,00 + IVA, sin descuento
  assert.equal(totales.premium, 5.18);  // $5,00 - 10 % + IVA
});

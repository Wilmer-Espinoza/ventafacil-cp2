const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const { crearApp } = require('../src/app');
const variantes = require('../config/variantes.json');

for (const nombre of ['basica', 'premium']) {
  test(`variante ${nombre}: modulos y acceso a funcionalidades`, async () => {
    const servidor = http.createServer(crearApp({
      modulos: variantes[nombre].modulos,
      nombreVariante: nombre
    }));

    servidor.listen(0, '127.0.0.1');
    await once(servidor, 'listening');

    const base = `http://127.0.0.1:${servidor.address().port}`;

    try {
      const respuestaInfo = await fetch(`${base}/api/info`);
      assert.equal(respuestaInfo.status, 200);
      const info = await respuestaInfo.json();
      assert.equal(info.variante, nombre);
      assert.deepEqual(info.modulosActivos, variantes[nombre].modulos);

      const login = await fetch(`${base}/api/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          usuario: 'admin',
          clave: 'admin123'
        })
      });
      assert.equal(login.status, 200);
      const { token } = await login.json();
      assert.ok(token);

      const headers = { Authorization: `Bearer ${token}` };

      for (const ruta of [
        '/api/productos',
        '/api/clientes',
        '/api/ventas'
      ]) {
        const respuesta = await fetch(`${base}${ruta}`, { headers });
        await respuesta.text();
        assert.equal(respuesta.status, 200, ruta);
      }

      for (const ruta of [
        '/api/reportes/resumen',
        '/api/descuentos',
        '/api/exportar/ventas.csv'
      ]) {
        const respuesta = await fetch(`${base}${ruta}`, { headers });
        await respuesta.text();
        assert.equal(
          respuesta.status,
          nombre === 'premium' ? 200 : 404,
          `${nombre}: ${ruta}`
        );
      }
    } finally {
      await new Promise((resolve, reject) => {
        servidor.close(error => error ? reject(error) : resolve());
        servidor.closeAllConnections();
      });
    }
  });
}

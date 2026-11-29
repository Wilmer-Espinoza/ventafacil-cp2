// Punto de entrada: levanta el servidor HTTP.
const http = require('node:http');
const variantes = require('../config/variantes.json');
const { crearApp } = require('./app');

const HOST = process.env.HOST || '127.0.0.1';
const PUERTO = Number(process.env.PORT ?? 3000);
if (!Number.isInteger(PUERTO) || PUERTO < 0 || PUERTO > 65535) {
  throw new Error('PORT debe ser un entero entre 0 y 65535');
}

const nombreVariante = (process.env.VARIANTE || 'basica')
  .trim()
  .toLowerCase();

if (!Object.hasOwn(variantes, nombreVariante)) {
  throw new Error('VARIANTE debe ser basica o premium');
}

const app = crearApp({
  modulos: variantes[nombreVariante].modulos,
  nombreVariante
});

const servidor = http.createServer(app);

servidor.listen(PUERTO, HOST, () => {
  console.log(`VentaFacil disponible en http://${HOST}:${servidor.address().port}`);
});

module.exports = servidor;

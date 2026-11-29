// CD para despliegues locales de variantes.
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const { spawn, spawnSync } = require('node:child_process');
const raiz = path.resolve(__dirname, '..');
const varianteCD = (process.env.CD_VARIANTE || '').trim().toLowerCase();

if (varianteCD && !['basica', 'premium'].includes(varianteCD)) {
  throw new Error('CD_VARIANTE debe ser basica o premium');
}

const carpeta = varianteCD
  ? path.join(raiz, '.local-deploy', 'variantes', varianteCD)
  : path.join(raiz, '.local-deploy', 'cd');
const estadoPath = path.join(carpeta, 'estado.json');
const lockPath = path.join(carpeta, 'despliegue.lock');
fs.mkdirSync(carpeta, { recursive: true });
const git = (...args) => {
  const r = spawnSync('git', args, { cwd: raiz, encoding: 'utf8', windowsHide: true });
  if (r.status !== 0) throw new Error(r.stderr || 'Git no disponible');
  return r.stdout.trim();
};
const estado = () => fs.existsSync(estadoPath) ? JSON.parse(fs.readFileSync(estadoPath, 'utf8')) : null;
function tarea(args) {
  const cli = process.env.npm_execpath || path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js');
  if (!fs.existsSync(cli)) throw new Error('Ejecute mediante npm run cd:local');
  const r = spawnSync(process.execPath, [cli, ...args], { cwd: raiz, stdio: 'inherit', windowsHide: true });
  if (r.error || r.status !== 0) throw new Error(`npm ${args.join(' ')} fallo; se conserva la release activa`);
}
async function libre(port) {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', e => e.code === 'EADDRINUSE' ? resolve(false) : reject(e));
    s.listen(port, '127.0.0.1', () => s.close(() => resolve(true)));
  });
}
function propio(info) {
  if (!Number.isInteger(info.pid)) return false;
  const relativo = path.relative(carpeta, info.servidor);
  if (relativo.startsWith('..') || path.isAbsolute(relativo)) return false;
  if (process.platform === 'win32') {
    const r = spawnSync('powershell.exe', ['-NoProfile', '-Command',
      `Get-CimInstance Win32_Process -Filter 'ProcessId = ${info.pid}' | Select-Object CommandLine | ConvertTo-Json -Compress`],
    { encoding: 'utf8', windowsHide: true });
    return r.stdout.trim() && JSON.parse(r.stdout).CommandLine?.includes(info.servidor);
  }
  return spawnSync('ps', ['-p', String(info.pid), '-o', 'args='], { encoding: 'utf8' }).stdout?.includes(info.servidor);
}
async function detener(info) {
  if (propio(info)) process.kill(info.pid, 'SIGTERM');
  const limite = Date.now() + 12000;
  while (!(await libre(info.port)) && Date.now() < limite) await new Promise(r => setTimeout(r, 150));
  if (!(await libre(info.port))) throw new Error('El puerto sigue ocupado; no se detendran procesos ajenos');
}
function iniciar(info) {
  const fd = fs.openSync(path.join(carpeta, `${info.id}.log`), 'a');
  try {
    const hijo = spawn(process.execPath, [info.servidor], { cwd: path.dirname(path.dirname(info.servidor)),
      env: {
        ...process.env,
        HOST: '127.0.0.1',
        PORT: String(info.port),
        NODE_ENV: 'production',
        VARIANTE: info.variante || 'basica',
        DEPLOYMENT_ID: info.id
      },
      detached: true, windowsHide: true, stdio: ['ignore', fd, fd] });
    hijo.unref();
    if (!hijo.pid) throw new Error('No se pudo iniciar el servidor');
    return { ...info, pid: hijo.pid };
  } finally { fs.closeSync(fd); }
}
async function comprobar(info) {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(info.url + '/api/salud', { signal: AbortSignal.timeout(1500) });
      const salud = await r.json();
      if (r.status !== 200 || salud.estado !== 'ok' || salud.despliegue !== info.id) throw new Error('Release inesperada');
      const pagina = await fetch(info.url, { signal: AbortSignal.timeout(1500) });
      if (pagina.status !== 200 || !/VentaF.cil/.test(await pagina.text())) throw new Error('Interfaz no disponible');
      return;
    } catch (e) {
      if (i === 39) throw e;
      await new Promise(r => setTimeout(r, 150));
    }
  }
}
async function desplegar() {
  const lock = fs.openSync(lockPath, 'wx');
  const intento = { fecha: new Date().toISOString(), commit: git('rev-parse', 'HEAD') };
  try {
    tarea(['test']);
    const dist = path.resolve(raiz, 'dist');
    if (dist !== path.join(raiz, 'dist')) throw new Error('Destino de construccion inesperado');
    tarea(['run', 'build']);
    const anterior = estado();
    const puertoPredeterminado = varianteCD === 'basica'
      ? 3031
      : varianteCD === 'premium' ? 3032 : 3010;

    const port = Number(process.env.CD_PORT || puertoPredeterminado);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('CD_PORT invalido');
    if (!(await libre(port)) && !(anterior && anterior.port === port && propio(anterior))) throw new Error(`Puerto ${port} ocupado por otro proceso`);
    const id = new Date().toISOString().replace(/[:.]/g, '-') + '-' + intento.commit.slice(0, 7);
    const release = path.join(carpeta, 'releases', id);
    fs.mkdirSync(path.dirname(release), { recursive: true });
    fs.cpSync(dist, release, { recursive: true });
    let nueva;
    try {
      if (anterior) await detener(anterior);
      nueva = iniciar({
        id,
        port,
        variante: varianteCD || 'basica',
        url: `http://127.0.0.1:${port}`,
        servidor: path.join(release, 'src/server.js'),
        commit: intento.commit
      });
      await comprobar(nueva);
      fs.writeFileSync(estadoPath, JSON.stringify(nueva, null, 2));
      intento.resultado = 'exitoso';
      intento.release = id;
      console.log(`CD LOCAL EXITOSO: ${nueva.url} | release ${id}`);
    } catch (e) {
      if (nueva) await detener(nueva);
      if (anterior) {
        const restaurada = iniciar(anterior);
        await comprobar(restaurada);
        fs.writeFileSync(estadoPath, JSON.stringify(restaurada, null, 2));
      }
      throw e;
    }
  } catch (e) { intento.resultado = 'bloqueado'; intento.error = e.message; throw e; }
  finally {
    fs.writeFileSync(path.join(carpeta, 'ultimo-intento.json'), JSON.stringify(intento, null, 2));
    fs.closeSync(lock); fs.unlinkSync(lockPath);
  }
}
(async () => {
  switch (process.argv[2]) {
    case 'instalar': {
      const hook = path.resolve(raiz, git('rev-parse', '--git-path', 'hooks/post-commit'));
      if (fs.existsSync(hook) && !fs.readFileSync(hook, 'utf8').includes('# VentaFacil CD local')) throw new Error('Existe otro hook; no se sobrescribio');
      fs.mkdirSync(path.dirname(hook), { recursive: true });
      fs.writeFileSync(hook, '#!/bin/sh\n# VentaFacil CD local\nif [ -f scripts/desplegar-local.js ]; then\n  node scripts/desplegar-local.js variantes\nfi\n', { mode: 0o755 });
      console.log('CD local instalado para los siguientes commits'); break;
    }
    case 'estado': { const info = estado(); if (!info) throw new Error('No existe una release activa'); await comprobar(info); console.log(JSON.stringify(info, null, 2)); break; }
    case 'detener': { const info = estado(); if (info) { await detener(info); fs.unlinkSync(estadoPath); } break; }
    case 'variantes': {
      for (const nombre of ['basica', 'premium']) {
        console.log(`Desplegando variante ${nombre}...`);

        const resultado = spawnSync(
          process.execPath,
          [__filename, 'desplegar'],
          {
            cwd: raiz,
            stdio: 'inherit',
            windowsHide: true,
            env: {
              ...process.env,
              CD_VARIANTE: nombre,
              CD_PORT: nombre === 'basica' ? '3031' : '3032'
            }
          }
        );

        if (resultado.error || resultado.status !== 0) {
          throw new Error(`No se completo el despliegue de ${nombre}`);
        }
      }
      break;
    }
    case 'desplegar': await desplegar(); break;
    default: throw new Error('Use instalar, desplegar, variantes, estado o detener');
  }
})().catch(e => { console.error(`CD BLOQUEADO: ${e.message}`); process.exitCode = 1; });

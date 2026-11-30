#!/usr/bin/env node
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const NODE_MODULES_DIR = path.join(ROOT_DIR, 'node_modules');
const HOST = '127.0.0.1';
const BASE_PORT = parseInt(getArgValue('--port') || '18080', 10);
const NO_OPEN = process.argv.includes('--no-open');
const FORCE_BUILD = process.argv.includes('--build');
const DEV_MODE = process.argv.includes('--dev');
const APP_ID = 'aiManagerPrompter';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json; charset=utf-8',
};

function getArgValue(flag) {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  return null;
}

function runNpm(args) {
  const result = process.platform === 'win32'
    ? spawnSync('cmd.exe', ['/d', '/s', '/c', `npm.cmd ${args.join(' ')}`], {
        cwd: ROOT_DIR,
        stdio: 'inherit',
      })
    : spawnSync('npm', args, {
        cwd: ROOT_DIR,
        stdio: 'inherit',
      });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    process.exit(result.status || 1);
  }
}

function ensureDependenciesAndBuild() {
  if (!fs.existsSync(NODE_MODULES_DIR)) {
    console.log('[1/2] 未检测到 node_modules，正在安装依赖 (npm install)...');
    runNpm(['install']);
  }

  if (DEV_MODE) {
    return;
  }

  if (FORCE_BUILD || !fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
    console.log('[2/2] 正在构建项目 (npm run build)...');
    runNpm(['run', 'build']);
  }
}

function openBrowser(url) {
  if (NO_OPEN) return;
  if (process.platform === 'win32') {
    spawn('cmd.exe', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
  } else if (process.platform === 'darwin') {
    spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
  } else {
    spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
  }
}

function checkExistingInstance(port) {
  return new Promise((resolve) => {
    const req = http.get(`http://${HOST}:${port}/__health`, { timeout: 800 }, (res) => {
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => resolve(res.statusCode === 200 && body.trim() === APP_ID));
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

function createStaticServer() {
  return http.createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', `http://${HOST}`);
    if (reqUrl.pathname === '/__health') {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(APP_ID);
      return;
    }

    let relPath = decodeURIComponent(reqUrl.pathname);
    if (relPath === '/') relPath = '/index.html';
    const targetPath = path.resolve(DIST_DIR, `.${relPath}`);

    if (targetPath !== DIST_DIR && !targetPath.startsWith(DIST_DIR + path.sep)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    fs.stat(targetPath, (err, stats) => {
      let filePath = null;
      if (!err && stats.isFile()) {
        filePath = targetPath;
      } else if (!path.extname(relPath)) {
        filePath = path.join(DIST_DIR, 'index.html');
      }

      if (!filePath) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }

      const ext = path.extname(filePath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      fs.readFile(filePath, (readErr, data) => {
        if (readErr) {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Internal Server Error');
          return;
        }
        res.writeHead(200, { 'Content-Type': contentType });
        res.end(data);
      });
    });
  });
}

function tryListen(server, port) {
  return new Promise((resolve, reject) => {
    const onError = (err) => {
      server.removeListener('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      server.removeListener('error', onError);
      resolve(server.address().port);
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, HOST);
  });
}

async function startStaticServer() {
  for (let offset = 0; offset < 20; offset++) {
    const port = BASE_PORT + offset;
    const server = createStaticServer();
    try {
      const boundPort = await tryListen(server, port);
      const url = `http://${HOST}:${boundPort}/`;
      console.log('==================================================');
      console.log('  AI Manager Prompter (AI标签提词器) 已启动');
      console.log(`  访问地址: ${url}`);
      console.log('  按 Ctrl+C 或关闭此窗口即可停止服务');
      console.log('==================================================');
      openBrowser(url);

      const shutdown = () => {
        server.close(() => process.exit(0));
      };
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
      return;
    } catch (err) {
      server.close();
      if (err.code === 'EADDRINUSE') {
        const isSelf = await checkExistingInstance(port);
        if (isSelf) {
          const url = `http://${HOST}:${port}/`;
          console.log(`[Info] AI标签提词器已经在运行中: ${url}`);
          openBrowser(url);
          return;
        }
        continue;
      }
      throw err;
    }
  }

  console.error('[Error] 未找到可用端口，请通过 --port 指定其他端口。');
  process.exit(1);
}

async function main() {
  if (Number.isNaN(BASE_PORT) || BASE_PORT <= 0 || BASE_PORT > 65535) {
    console.error('[Error] 无效端口号，请传入 1-65535 之间的数字。');
    process.exit(1);
  }

  ensureDependenciesAndBuild();

  if (DEV_MODE) {
    console.log('正在以开发模式启动 (npm run tinygeeker)...');
    runNpm(['run', 'tinygeeker']);
    return;
  }

  await startStaticServer();
}

main().catch((err) => {
  console.error('[Error]', err.message || err);
  process.exit(1);
});

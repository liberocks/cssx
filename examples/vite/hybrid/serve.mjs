import { spawn } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const children = [
  spawn(process.execPath, [resolve(here, 'static.mjs')], { stdio: 'inherit', env: process.env }),
  spawn(process.execPath, [resolve(here, 'server.mjs')], { stdio: 'inherit', env: process.env }),
];

for (const child of children) {
  child.once('error', (error) => {
    console.error(error);
    process.exitCode = 1;
    shutdown();
  });
  child.once('exit', (code) => {
    if (code !== 0) process.exitCode = code ?? 1;
    shutdown();
  });
}

let shuttingDown = false;
function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) child.kill('SIGTERM');
}

for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, shutdown);

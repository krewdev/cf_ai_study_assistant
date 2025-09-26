#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { setTimeout as wait } from 'node:timers/promises';

function log(msg) {
  process.stdout.write(msg + "\n");
}

async function startWorker() {
  const child = spawn('npx', ['--yes', 'wrangler', 'dev', '-c', 'wrangler.worker.toml'], {
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let ready = false;
  child.stdout.on('data', (d) => {
    const s = d.toString();
    if (s.includes('Listening on') || s.includes('http://127.0.0.1:8787')) {
      ready = true;
    }
    process.stdout.write(s);
  });
  child.stderr.on('data', (d) => process.stderr.write(d.toString()));

  // wait up to 20s for readiness
  const startedAt = Date.now();
  while (!ready && Date.now() - startedAt < 20000) {
    await wait(500);
  }
  if (!ready) {
    child.kill('SIGTERM');
    throw new Error('Worker did not become ready in time');
  }
  return child;
}

async function request(path, init = {}) {
  const url = 'http://127.0.0.1:8787' + path;
  const resp = await fetch(url, { headers: { 'content-type': 'application/json' }, ...init });
  const ct = resp.headers.get('content-type') || '';
  const body = ct.includes('application/json') ? await resp.json() : await resp.text();
  return { ok: resp.ok, status: resp.status, body };
}

async function main() {
  log('Starting local worker...');
  const child = await startWorker();
  try {
    // start session
    log('Hitting /session/start');
    const start = await request('/session/start', { method: 'POST', body: JSON.stringify({ topic: 'CI Smoke Test' }) });
    if (!start.ok || !start.body.sessionId) {
      throw new Error('start failed: ' + JSON.stringify(start));
    }
    const sessionId = start.body.sessionId;

    // get score
    log('Hitting /session/:id/score');
    const score = await request(`/session/${sessionId}/score`, { method: 'GET' });
    if (!score.ok || typeof score.body.questionsAsked !== 'number') {
      throw new Error('score failed: ' + JSON.stringify(score));
    }

    log('Smoke test passed.');
  } finally {
    child.kill('SIGTERM');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});



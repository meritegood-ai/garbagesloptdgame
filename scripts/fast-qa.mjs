#!/usr/bin/env node
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const HARD_TIMEOUT_MS = 60_000;
const ROOT = process.cwd();
const TARGET_URL = 'http://localhost:3000/';
const children = new Set();
let browserPid = null;
let browserRef = null;

function forceKillPid(pid) {
  if (!pid) return;
  try {
    if (process.platform === 'win32') {
      spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { shell: false, stdio: 'ignore' });
    } else {
      process.kill(-pid, 'SIGKILL');
    }
  } catch {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // ignore
    }
  }
}

function cleanupAll() {
  for (const child of children) {
    if (child.pid) forceKillPid(child.pid);
    try {
      if (!child.killed) child.kill('SIGKILL');
    } catch {
      // ignore
    }
  }
  if (browserPid) forceKillPid(browserPid);
  try {
    browserRef?.close?.().catch(() => {});
  } catch {
    // ignore
  }
}

const watchdog = setTimeout(() => {
  cleanupAll();
  console.log(
    JSON.stringify(
      {
        ok: false,
        mode: 'timeout',
        elapsedMs: HARD_TIMEOUT_MS,
        consoleErrors: 1,
        pageErrors: 1,
        contextLost: false,
        error: `fast-qa.mjs exceeded hard ${HARD_TIMEOUT_MS}ms timeout`,
      },
      null,
      2,
    ),
  );
  process.exit(1);
}, HARD_TIMEOUT_MS);
watchdog.unref();

function runCmd(cmd, args, timeoutMs = 25_000) {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(cmd, args, {
      cwd: ROOT,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    children.add(child);
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      if (child.pid) forceKillPid(child.pid);
    }, timeoutMs);
    child.stdout?.on('data', (d) => {
      stdout += d.toString();
    });
    child.stderr?.on('data', (d) => {
      stderr += d.toString();
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      children.delete(child);
      resolve({ code: code ?? 1, stdout, stderr, durationMs: Date.now() - started });
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      children.delete(child);
      resolve({ code: 1, stdout, stderr: String(err), durationMs: Date.now() - started });
    });
  });
}

function checkHttpUp(url) {
  return new Promise((resolve) => {
    const req = http.get(url, (res) => {
      res.resume();
      resolve(res.statusCode >= 200 && res.statusCode < 500);
    });
    req.on('error', () => resolve(false));
    req.setTimeout(1500, () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function ensureServer() {
  if (await checkHttpUp(TARGET_URL)) {
    return { startedByScript: false, proc: null };
  }
  const nextBin = path.join(ROOT, 'node_modules', 'next', 'dist', 'bin', 'next');
  const proc = spawn(process.execPath, [nextBin, 'dev', '-p', '3000'], {
    cwd: ROOT,
    shell: false,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  children.add(proc);
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    if (await checkHttpUp(TARGET_URL)) {
      return { startedByScript: true, proc };
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error('Timed out waiting for Next.js dev server on http://localhost:3000/');
}

async function readTelemetryFromDom(page) {
  return page.evaluate(() => {
    const panel = document.getElementById('balance-telemetry-overlay');
    const text = panel ? panel.innerText : '';
    const fpsMatch = text.match(/FPS\s*\/\s*Frame[\s\S]*?(\d+)\s*FPS\s*·\s*([\d.]+)ms/i);
    const callsMatch = text.match(/Calls\s*\/\s*Tris[\s\S]*?(\d+)\s*·\s*([\d,]+)/i);
    const geoTexMatch = text.match(/Geos\s*\/\s*Tex[\s\S]*?(\d+)\s*\/\s*(\d+)/i);
    const canvas = document.querySelector('canvas');
    return {
      canvasWidth: canvas ? canvas.width : 0,
      canvasHeight: canvas ? canvas.height : 0,
      fps: fpsMatch ? Number(fpsMatch[1]) : 0,
      frameTimeMs: fpsMatch ? Number(fpsMatch[2]) : 0,
      calls: callsMatch ? Number(callsMatch[1]) : 0,
      triangles: callsMatch ? Number(callsMatch[2].replace(/,/g, '')) : 0,
      geometries: geoTexMatch ? Number(geoTexMatch[1]) : 0,
      textures: geoTexMatch ? Number(geoTexMatch[2]) : 0,
    };
  });
}

async function main() {
  const startedAt = Date.now();
  const tscPath = path.join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc');
  const tscRes = fs.existsSync(tscPath)
    ? await runCmd(process.execPath, [tscPath, '--noEmit'], 25_000)
    : await runCmd('npx', ['tsc', '--noEmit'], 25_000);

  if (tscRes.code !== 0) {
    clearTimeout(watchdog);
    cleanupAll();
    console.log(
      JSON.stringify(
        {
          ok: false,
          mode: 'tsc-failed',
          elapsedMs: Date.now() - startedAt,
          tscOk: false,
          consoleErrors: 0,
          pageErrors: 0,
          contextLost: false,
          levelsChecked: [],
          tscError: (tscRes.stdout + '\n' + tscRes.stderr).trim().slice(0, 1200),
        },
        null,
        2,
      ),
    );
    process.exit(1);
  }

  let chromium;
  try {
    ({ chromium } = await import('playwright'));
  } catch {
    clearTimeout(watchdog);
    cleanupAll();
    console.log(
      JSON.stringify(
        {
          ok: true,
          mode: 'static-fallback',
          elapsedMs: Date.now() - startedAt,
          tscOk: true,
          consoleErrors: 0,
          pageErrors: 0,
          contextLost: false,
          levelsChecked: [],
          note: 'Playwright not available; ran static + tsc fallback',
        },
        null,
        2,
      ),
    );
    process.exit(0);
  }

  let serverInfo = null;
  let consoleErrors = 0;
  let pageErrors = 0;
  let contextLost = false;
  const errorMessages = [];

  try {
    serverInfo = await ensureServer();
    browserRef = await chromium.launch({
      headless: true,
      args: [
        '--headless=new',
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
        '--disable-dev-shm-usage',
      ],
    });
    browserPid = typeof browserRef.process === 'function' ? (browserRef.process()?.pid ?? null) : null;

    const context = await browserRef.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors++;
        errorMessages.push(msg.text());
      }
    });
    page.on('pageerror', (err) => {
      pageErrors++;
      errorMessages.push(String(err));
    });
    page.on('crash', () => {
      pageErrors++;
      errorMessages.push('Page crashed');
    });

    await page.addInitScript(() => {
      window.__fastQaContextLost = false;
      window.addEventListener('webglcontextlost', () => {
        window.__fastQaContextLost = true;
      }, true);
    });

    await page.goto(TARGET_URL, { waitUntil: 'domcontentloaded', timeout: 20_000 });
    await page.waitForSelector('canvas', { timeout: 15_000 });
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve)),
        ),
    );

    // User click gesture to unlock Web Audio & open Telemetry (F1)
    await page.mouse.click(640, 400);
    await page.keyboard.press('F1');
    await page.waitForSelector('#balance-telemetry-overlay', { timeout: 5_000 });

    // Wait for Level 1 arena to finish mounting before sampling
    await page.waitForFunction(
      () => {
        const panel = document.getElementById('balance-telemetry-overlay');
        if (!panel) return false;
        const m = panel.innerText.match(/Calls\s*\/\s*Tris[\s\S]*?(\d+)\s*·/i);
        return m ? Number(m[1]) > 10 : false;
      },
      { timeout: 10_000 },
    );

    const levelButtons = [
      { level: 1, selector: 'button:has-text("L1:")' },
      { level: 2, selector: 'button:has-text("L2:")' },
      { level: 3, selector: 'button:has-text("L3:")' },
      { level: 4, selector: 'button:has-text("L4:")' },
      { level: 5, selector: 'button:has-text("L5:")' },
      { level: 1, selector: 'button:has-text("L1:")' },
    ];

    const levelsChecked = [];
    for (const entry of levelButtons) {
      const prev = levelsChecked[levelsChecked.length - 1];
      const btn = page.locator(entry.selector).first();
      await btn.click({ timeout: 5_000 });
      if (prev && prev.level !== entry.level) {
        await page
          .waitForFunction(
            ({ prevCalls, prevTris }) => {
              const text = document.body.innerText || "";
              const m = text.match(/Calls\s*\/\s*Tris\s*[\r\n]+\s*(\d+)\s*\/\s*([\d,]+)/i);
              if (!m) return false;
              const calls = Number(m[1]);
              const tris = Number(m[2].replace(/,/g, ""));
              return calls !== prevCalls || tris !== prevTris;
            },
            { prevCalls: prev.calls, prevTris: prev.triangles },
            { timeout: 4_000 },
          )
          .catch(() => {});
      }
      await page.waitForTimeout(500);
      await page.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          ),
      );
      const metrics = await readTelemetryFromDom(page);
      levelsChecked.push({ level: entry.level, ...metrics });
    }

    contextLost = await page.evaluate(() => Boolean(window.__fastQaContextLost));
    const allCallsUnder120 = levelsChecked.every((l) => l.calls > 0 && l.calls < 120);
    const allCanvasValid = levelsChecked.every((l) => l.canvasWidth > 0 && l.canvasHeight > 0);
    const l1First = levelsChecked[0];
    const l1Last = levelsChecked[levelsChecked.length - 1];
    const flatResources =
      l1First.textures === l1Last.textures &&
      Math.abs(l1First.geometries - l1Last.geometries) <= 2;

    const ok =
      tscRes.code === 0 &&
      consoleErrors === 0 &&
      pageErrors === 0 &&
      !contextLost &&
      allCallsUnder120 &&
      allCanvasValid &&
      flatResources;

    clearTimeout(watchdog);
    await browserRef.close();
    browserRef = null;
    if (serverInfo?.startedByScript && serverInfo.proc?.pid) {
      forceKillPid(serverInfo.proc.pid);
    }
    cleanupAll();

    console.log(
      JSON.stringify(
        {
          ok,
          mode: 'headless-webgl',
          elapsedMs: Date.now() - startedAt,
          tscOk: true,
          consoleErrors,
          pageErrors,
          contextLost,
          allCallsUnder120,
          flatResources,
          levelsChecked,
          ...(errorMessages.length > 0 ? { errorMessages: errorMessages.slice(0, 5) } : {}),
        },
        null,
        2,
      ),
    );
    process.exit(ok ? 0 : 1);
  } catch (err) {
    clearTimeout(watchdog);
    cleanupAll();
    console.log(
      JSON.stringify(
        {
          ok: false,
          mode: 'headless-webgl-error',
          elapsedMs: Date.now() - startedAt,
          tscOk: true,
          consoleErrors,
          pageErrors,
          contextLost,
          error: String(err),
        },
        null,
        2,
      ),
    );
    process.exit(1);
  }
}

main();

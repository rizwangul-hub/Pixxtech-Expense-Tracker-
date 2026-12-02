import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { applyCpanelStdinGuard } from '../utils/cpanelRuntimeFix.js';
import {
  createIsolatedFontconfig,
  getLocalBrowserExecutablePath,
  resolveChromiumRuntimeDir,
} from '../utils/puppeteerLauncher.js';

test('cpanelRuntimeFix: replaces throwing process.stdin with safe Readable stream', () => {
  const originalDesc = Object.getOwnPropertyDescriptor(process, 'stdin');
  try {
    Object.defineProperty(process, 'stdin', {
      configurable: true,
      get() {
        const err = new Error('open EEXIST');
        err.code = 'EEXIST';
        throw err;
      },
    });

    assert.doesNotThrow(() => applyCpanelStdinGuard());
    assert.equal(typeof process.stdin.on, 'function');
  } finally {
    if (originalDesc) {
      Object.defineProperty(process, 'stdin', originalDesc);
    }
  }
});

test('puppeteerLauncher: resolves a writable isolated runtime directory outside Vercel', () => {
  const prevVercel = process.env.VERCEL;
  try {
    delete process.env.VERCEL;
    const dir = resolveChromiumRuntimeDir();
    assert.ok(dir.includes('chromium-runtime'));
    assert.equal(fs.existsSync(dir), true);
  } finally {
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;
  }
});

test('puppeteerLauncher: respects PUPPETEER_EXECUTABLE_PATH when file exists', () => {
  const prev = process.env.PUPPETEER_EXECUTABLE_PATH;
  try {
    process.env.PUPPETEER_EXECUTABLE_PATH = process.execPath;
    assert.equal(getLocalBrowserExecutablePath(), process.execPath);
  } finally {
    if (prev === undefined) delete process.env.PUPPETEER_EXECUTABLE_PATH;
    else process.env.PUPPETEER_EXECUTABLE_PATH = prev;
  }
});

test('puppeteerLauncher: creates isolated fontconfig pointing to extracted fonts directory', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'fontconfig-test-'));
  try {
    const fakeFontsDir = path.join(tmpRoot, 'extract', 'fonts');
    const fakeUserDir = path.join(tmpRoot, 'profile');
    fs.mkdirSync(fakeFontsDir, { recursive: true });
    fs.mkdirSync(fakeUserDir, { recursive: true });

    const { fontConfigDir, fontConfigFile } = createIsolatedFontconfig(fakeUserDir, fakeFontsDir);
    assert.equal(fs.existsSync(fontConfigFile), true);
    assert.equal(fontConfigDir, path.dirname(fontConfigFile));

    const xml = fs.readFileSync(fontConfigFile, 'utf8');
    assert.ok(xml.includes(`<dir>${fakeFontsDir}</dir>`));
    assert.ok(xml.includes(`<dir>${path.join(fakeFontsDir, 'fonts')}</dir>`));
    assert.ok(xml.includes('<family>Open Sans</family>'));
    assert.ok(xml.includes(`<cachedir>${path.join(fakeUserDir, 'fontconfig-cache')}</cachedir>`));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

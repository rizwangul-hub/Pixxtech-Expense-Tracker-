import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import { applyCpanelStdinGuard } from '../utils/cpanelRuntimeFix.js';
import {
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

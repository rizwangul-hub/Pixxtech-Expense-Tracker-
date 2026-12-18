import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { applyCpanelStdinGuard } from './cpanelRuntimeFix.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BACKEND_ROOT = path.resolve(__dirname, '..');

let chromiumExtractionPromise = null;
let al2023ExtractionPromise = null;

// Serialize Puppeteer browser lifecycles on memory/NPROC-constrained shared hosts (cPanel/CloudLinux)
// so concurrent PDF requests never spawn overlapping Chromium instances and trigger LVE 503 kills.
let browserLockQueue = Promise.resolve();
const BROWSER_LOCK_TIMEOUT_MS = 120000;

/**
 * Locate an already-installed system browser executable across Windows, Linux, and macOS.
 */
export const getLocalBrowserExecutablePath = () => {
  const envPath = process.env.PUPPETEER_EXECUTABLE_PATH || process.env.CHROME_EXECUTABLE_PATH;
  if (envPath && fs.existsSync(envPath)) {
    return envPath;
  }

  const commonPaths = [
    // Windows
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    // Linux / cPanel / CloudLinux
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/lib/chromium/chromium',
    '/snap/bin/chromium',
    '/opt/google/chrome/chrome',
    // macOS
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
  ];

  for (const candidate of commonPaths) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  return undefined;
};

/**
 * Detect shared Linux hosts (e.g. cPanel / CloudLinux / Passenger) without a system browser
 * and outside Vercel/Lambda serverless containers, where spawning headless Chromium can trip LVE limits (503).
 */
export const isConstrainedLinuxHost = ({
  platform = process.platform,
  env = process.env,
  localExecutablePath = getLocalBrowserExecutablePath(),
} = {}) => {
  if (platform !== 'linux') return false;
  if (env.VERCEL || env.AWS_LAMBDA_FUNCTION_NAME) return false;
  if (env.FORCE_CHROMIUM_PDF === 'true') return false;
  return !localExecutablePath;
};

/**
 * Verify whether a directory is writable and supports setting executable file permissions
 * (cPanel shared `/tmp` is frequently shared or mounted `noexec`, whereas `<backendRoot>/tmp`
 * belongs exclusively to the app user).
 */
const isExecutableWritableDir = (dirPath) => {
  try {
    fs.mkdirSync(dirPath, { recursive: true });
    const probeFile = path.join(dirPath, `.probe-${process.pid}-${Date.now()}`);
    fs.writeFileSync(probeFile, 'ok');
    if (process.platform !== 'win32') {
      fs.chmodSync(probeFile, 0o700);
      fs.accessSync(probeFile, fs.constants.X_OK | fs.constants.W_OK);
    }
    fs.unlinkSync(probeFile);
    return true;
  } catch {
    return false;
  }
};

/**
 * Choose an isolated writable runtime directory for Chromium extraction & user profiles.
 */
export const resolveChromiumRuntimeDir = () => {
  if (!process.env.VERCEL) {
    const appRuntimeDir = path.join(BACKEND_ROOT, 'tmp', 'chromium-runtime');
    if (isExecutableWritableDir(appRuntimeDir)) {
      return appRuntimeDir;
    }
  }

  const sysRuntimeDir = path.join(os.tmpdir(), 'pixx-chromium-runtime');
  try {
    fs.mkdirSync(sysRuntimeDir, { recursive: true });
    return sysRuntimeDir;
  } catch {
    return os.tmpdir();
  }
};

/**
 * Remove any incomplete or corrupted Chromium extraction artifacts in the isolated runtime directory
 * so `@sparticuz/chromium` does not short-circuit on a broken binary or fail with `EEXIST`.
 */
const cleanCorruptExtractArtifacts = (extractDir, forceClean = false) => {
  const binPath = path.join(extractDir, 'chromium');
  const fontsDir = path.join(extractDir, 'fonts');

  if (!forceClean && fs.existsSync(binPath)) {
    try {
      const stat = fs.statSync(binPath);
      if (stat.isFile() && stat.size > 10 * 1024 * 1024 && fs.existsSync(fontsDir)) {
        return; // Valid binary and fonts already extracted
      }
    } catch {
      // Proceed to cleanup below
    }
  }

  const targets = [
    binPath,
    fontsDir,
    path.join(extractDir, 'al2023'),
    path.join(extractDir, 'libGLESv2.so'),
    path.join(extractDir, 'libEGL.so'),
    path.join(extractDir, 'libvulkan.so.1'),
    path.join(extractDir, 'vk_swiftshader_icd.json'),
  ];

  for (const target of targets) {
    try {
      fs.rmSync(target, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  }
};

/**
 * Ensure `al2023/lib` (`libnss3.so`, `libnspr4.so`, `libexpat.so.1`, etc.) is available on
 * non-Amazon-Linux cPanel/CloudLinux hosts where `@sparticuz/chromium` skips extracting `al2023.tar.br`.
 */
const ensureAl2023LibsExtracted = async (chromiumModule, extractDir) => {
  if (process.platform !== 'linux') return null;

  const alLibDir = path.join(extractDir, 'al2023', 'lib');
  if (fs.existsSync(path.join(alLibDir, 'libnss3.so'))) {
    return alLibDir;
  }

  if (al2023ExtractionPromise) {
    return al2023ExtractionPromise;
  }

  al2023ExtractionPromise = (async () => {
    const prevTmpDir = process.env.TMPDIR;
    const prevTmp = process.env.TMP;
    const prevTemp = process.env.TEMP;
    try {
      const brPath = path.join(BACKEND_ROOT, 'node_modules', '@sparticuz', 'chromium', 'bin', 'al2023.tar.br');
      if (!fs.existsSync(brPath) || typeof chromiumModule?.inflate !== 'function') return null;

      fs.mkdirSync(extractDir, { recursive: true });
      process.env.TMPDIR = extractDir;
      process.env.TMP = extractDir;
      process.env.TEMP = extractDir;

      await chromiumModule.inflate(brPath);
      return fs.existsSync(alLibDir) ? alLibDir : null;
    } catch (err) {
      console.warn('[PDF Launcher] Optional al2023.tar.br extraction skipped:', err.message);
      return null;
    } finally {
      if (prevTmpDir === undefined) delete process.env.TMPDIR;
      else process.env.TMPDIR = prevTmpDir;
      if (prevTmp === undefined) delete process.env.TMP;
      else process.env.TMP = prevTmp;
      if (prevTemp === undefined) delete process.env.TEMP;
      else process.env.TEMP = prevTemp;
    }
  })().finally(() => {
    al2023ExtractionPromise = null;
  });

  return al2023ExtractionPromise;
};

/**
 * Extract `@sparticuz/chromium` safely under a serialized lock into an isolated runtime directory.
 */
const extractSparticuzChromium = async (chromium, extractDir) => {
  if (chromiumExtractionPromise) {
    const existingPath = await chromiumExtractionPromise;
    if (existingPath && fs.existsSync(existingPath)) {
      return existingPath;
    }
    chromiumExtractionPromise = null;
  }

  chromiumExtractionPromise = (async () => {
    const runWithIsolatedTmpDir = async (forceClean = false) => {
      if (forceClean) {
        try {
          fs.rmSync(extractDir, { recursive: true, force: true });
        } catch {
          // Ignore cleanup errors before fresh extraction
        }
      }
      fs.mkdirSync(extractDir, { recursive: true });
      cleanCorruptExtractArtifacts(extractDir, forceClean);

      const prevTmpDir = process.env.TMPDIR;
      const prevTmp = process.env.TMP;
      const prevTemp = process.env.TEMP;

      process.env.TMPDIR = extractDir;
      process.env.TMP = extractDir;
      process.env.TEMP = extractDir;

      try {
        const execPath = await chromium.executablePath();
        if (process.platform !== 'win32' && execPath && fs.existsSync(execPath)) {
          try {
            fs.chmodSync(execPath, 0o700);
          } catch {
            // Ignore if already executable or managed by filesystem
          }
        }
        return execPath;
      } finally {
        if (prevTmpDir === undefined) delete process.env.TMPDIR;
        else process.env.TMPDIR = prevTmpDir;
        if (prevTmp === undefined) delete process.env.TMP;
        else process.env.TMP = prevTmp;
        if (prevTemp === undefined) delete process.env.TEMP;
        else process.env.TEMP = prevTemp;
      }
    };

    try {
      return await runWithIsolatedTmpDir(false);
    } catch (firstErr) {
      // If a half-extracted file or directory caused EEXIST / ENOENT, wipe our isolated cache and retry once
      if (firstErr?.code === 'EEXIST' || /EEXIST|ENOENT/i.test(firstErr?.message || '')) {
        return await runWithIsolatedTmpDir(true);
      }
      throw firstErr;
    }
  })().catch((err) => {
    chromiumExtractionPromise = null;
    throw err;
  });

  return chromiumExtractionPromise;
};

const escapeXml = (str) =>
  String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

/**
 * Build a per-launch Fontconfig configuration pointing directly at the extracted
 * `@sparticuz/chromium` font directory (`extractDir/fonts`) and system font directories.
 *
 * `@sparticuz/chromium`'s bundled `fonts.conf` hardcodes `/tmp/fonts` and `/var/task/fonts`,
 * which causes Linux/cPanel PDFs to render borders/colors with completely blank text when
 * Chromium is extracted into an isolated app runtime directory.
 */
export const createIsolatedFontconfig = (userDataDir, fontsDir) => {
  const fontConfigDir = path.join(userDataDir, 'fontconfig');
  const fontCacheDir = path.join(userDataDir, 'fontconfig-cache');
  const fontConfigFile = path.join(fontConfigDir, 'fonts.conf');

  fs.mkdirSync(fontConfigDir, { recursive: true });
  fs.mkdirSync(fontCacheDir, { recursive: true });

  const fontDirs = [
    fontsDir,
    path.join(fontsDir, 'fonts'),
    '/usr/share/fonts',
    '/usr/local/share/fonts',
    '/tmp/fonts',
  ].filter(Boolean);

  const uniqueFontDirs = [...new Set(fontDirs)];
  const dirTags = uniqueFontDirs.map((dir) => `  <dir>${escapeXml(dir)}</dir>`).join('\n');

  const xml = `<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "fonts.dtd">
<fontconfig>
${dirTags}
  <cachedir>${escapeXml(fontCacheDir)}</cachedir>
  <alias>
    <family>sans-serif</family>
    <prefer><family>Open Sans</family></prefer>
  </alias>
  <alias>
    <family>Arial</family>
    <prefer><family>Open Sans</family></prefer>
  </alias>
  <alias>
    <family>Helvetica</family>
    <prefer><family>Open Sans</family></prefer>
  </alias>
  <config></config>
</fontconfig>
`;

  fs.writeFileSync(fontConfigFile, xml, 'utf8');
  return { fontConfigDir, fontConfigFile };
};

/**
 * Build sanitized, deterministic Chromium flags for `@sparticuz/chromium` (`chrome-headless-shell`)
 * avoiding the `headless: true` (`--headless=new`), `--headless='shell'`, and `PdfOopif` conflicts
 * introduced in `puppeteer-core@25` + `@sparticuz/chromium@153`.
 */
export const buildSparticuzLaunchArgs = ({ singleProcess = true } = {}) => {
  const args = [
    '--headless',
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--no-zygote',
    ...(singleProcess ? ['--single-process'] : []),
    '--disable-dev-shm-usage',
    '--disable-gpu',
    '--disable-software-rasterizer',
    '--disable-webgl',
    '--renderer-process-limit=1',
    '--js-flags=--max-old-space-size=128',
    '--disk-cache-size=1',
    '--media-cache-size=1',
    '--no-first-run',
    '--no-default-browser-check',
    '--no-pings',
    '--disable-extensions',
    '--disable-background-networking',
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
    '--disable-breakpad',
    '--disable-crash-reporter',
    '--disable-default-apps',
    '--disable-domain-reliability',
    '--disable-hang-monitor',
    '--disable-ipc-flooding-protection',
    '--disable-popup-blocking',
    '--disable-print-preview',
    '--disable-sync',
    '--disable-site-isolation-trials',
    '--disable-web-security',
    '--allow-running-insecure-content',
    '--ignore-gpu-blocklist',
    '--font-render-hinting=none',
    '--hide-scrollbars',
    '--mute-audio',
    '--enable-automation',
    '--disable-features=AudioServiceOutOfProcess,IsolateOrigins,site-per-process,Translate,BackForwardCache,AcceptCHFrame,MediaRouter,OptimizationHints,PdfOopif',
    'about:blank',
  ];
  return [...new Set(args)];
};

/**
 * Run a lightweight diagnostic probe waiting for stream `close` (rather than `exit`)
 * so exact exit signal and shared-library loader stderr are captured if launch fails.
 */
const probeExecutableFailure = (executablePath, launchEnv) =>
  new Promise((resolve) => {
    if (!executablePath || process.platform === 'win32') {
      resolve('');
      return;
    }

    let stderr = '';
    let settled = false;
    const finish = (info) => {
      if (!settled) {
        settled = true;
        resolve(info);
      }
    };

    try {
      const child = spawn(executablePath, ['--headless', '--no-sandbox', '--version'], {
        env: launchEnv,
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      const timer = setTimeout(() => {
        try {
          child.kill('SIGKILL');
        } catch {
          // Ignore
        }
        finish(`probe timeout; stderr=${stderr.trim().slice(0, 300)}`);
      }, 2500);

      child.stderr?.on('data', (chunk) => {
        if (stderr.length < 1000) stderr += chunk.toString('utf8');
      });
      child.on('error', (err) => {
        clearTimeout(timer);
        finish(`probe spawn error: ${err.message}`);
      });
      child.on('close', (code, signal) => {
        clearTimeout(timer);
        finish(
          `probe code=${code} signal=${signal || 'none'}${stderr.trim() ? ` stderr=${stderr.trim().slice(0, 400)}` : ''}`
        );
      });
    } catch (err) {
      finish(`probe failed: ${err.message}`);
    }
  });

const acquireBrowserSlot = async () => {
  let releasePrevious;
  const previous = browserLockQueue;
  browserLockQueue = new Promise((resolve) => {
    releasePrevious = resolve;
  });

  await previous;
  let released = false;
  let timeoutId = null;

  const release = () => {
    if (released) return;
    released = true;
    if (timeoutId) clearTimeout(timeoutId);
    releasePrevious();
  };

  timeoutId = setTimeout(release, BROWSER_LOCK_TIMEOUT_MS);
  if (typeof timeoutId.unref === 'function') timeoutId.unref();

  return release;
};

/**
 * Launch a headless Puppeteer browser compatible with Windows desktop, cPanel/CloudLinux,
 * and Vercel serverless environments. Automatically serializes launches, isolates userDataDir,
 * applies CloudLinux memory/thread caps, and cleans profiles on `.close()`.
 */
export const launchPdfBrowser = async () => {
  applyCpanelStdinGuard();

  const releaseSlot = await acquireBrowserSlot();
  let stage = 'import-browser-deps';
  let cleanupDone = false;
  const safeReleaseSlot = () => {
    if (!cleanupDone) {
      cleanupDone = true;
      releaseSlot();
    }
  };

  try {
    const chromiumNs = await import('@sparticuz/chromium');
    const chromium = chromiumNs.default;
    const puppeteer = (await import('puppeteer-core')).default;

    // Disable SwiftShader WebGL stack for HTML->PDF rendering to lower memory & library footprint on shared hosts
    try {
      if ('setGraphicsMode' in chromium) {
        chromium.setGraphicsMode = false;
      }
    } catch {
      // Ignore if getter/setter differs
    }

    stage = 'resolve-runtime-dir';
    const runtimeDir = resolveChromiumRuntimeDir();
    const extractDir = path.join(runtimeDir, 'extract');
    const profilesBaseDir = path.join(runtimeDir, 'profiles');
    fs.mkdirSync(profilesBaseDir, { recursive: true });

    stage = 'resolve-executable';
    const localExecutablePath = getLocalBrowserExecutablePath();
    const executablePath = localExecutablePath || (await extractSparticuzChromium(chromium, extractDir));

    const alLibDir =
      !localExecutablePath && process.platform === 'linux'
        ? await ensureAl2023LibsExtracted(chromiumNs, extractDir)
        : null;

    stage = 'create-profile-dir';
    const userDataDir = fs.mkdtempSync(path.join(profilesBaseDir, 'chrome-'));

    const xdgConfigHome = path.join(userDataDir, '.config');
    const xdgCacheHome = path.join(userDataDir, '.cache');
    fs.mkdirSync(xdgConfigHome, { recursive: true });
    fs.mkdirSync(xdgCacheHome, { recursive: true });

    const baseEnv = {
      ...process.env,
      HOME: process.platform === 'win32' ? process.env.HOME : userDataDir,
      XDG_CONFIG_HOME: xdgConfigHome,
      XDG_CACHE_HOME: xdgCacheHome,
      // Bound glibc malloc arenas and threadpools so shared CloudLinux cPanel LVE accounts
      // do not hit NPROC / VMEM spikes and trigger 503 / SIGKILL.
      MALLOC_ARENA_MAX: '2',
      OMP_NUM_THREADS: '1',
      OPENBLAS_NUM_THREADS: '1',
      UV_THREADPOOL_SIZE: '1',
    };

    if (!localExecutablePath && process.platform !== 'win32') {
      const fontsDir = path.join(extractDir, 'fonts');
      if (fs.existsSync(fontsDir)) {
        const { fontConfigDir, fontConfigFile } = createIsolatedFontconfig(userDataDir, fontsDir);
        baseEnv.FONTCONFIG_PATH = fontConfigDir;
        baseEnv.FONTCONFIG_FILE = fontConfigFile;
      }
    }

    const withAlLibSuffix = alLibDir
      ? (process.env.LD_LIBRARY_PATH ? `${process.env.LD_LIBRARY_PATH}:${alLibDir}` : alLibDir)
      : process.env.LD_LIBRARY_PATH;
    const withAlLibPrefix = alLibDir
      ? (process.env.LD_LIBRARY_PATH ? `${alLibDir}:${process.env.LD_LIBRARY_PATH}` : alLibDir)
      : process.env.LD_LIBRARY_PATH;

    const constrainedHost = isConstrainedLinuxHost({ localExecutablePath });
    const launchAttempts = localExecutablePath
      ? [
          {
            label: 'local-browser',
            options: {
              headless: true,
              args: [
                '--no-sandbox',
                '--disable-setuid-sandbox',
                '--disable-dev-shm-usage',
                '--disable-gpu',
                '--renderer-process-limit=1',
              ],
              executablePath,
              userDataDir,
              env: baseEnv,
            },
          },
        ]
      : constrainedHost
      ? [
          {
            label: 'sparticuz-shell-single-process',
            options: {
              headless: 'shell',
              ignoreDefaultArgs: true,
              args: buildSparticuzLaunchArgs({ singleProcess: true }),
              executablePath,
              userDataDir,
              env: {
                ...baseEnv,
                ...(withAlLibSuffix ? { LD_LIBRARY_PATH: withAlLibSuffix } : {}),
              },
            },
          },
          {
            label: 'sparticuz-shell-multi-process',
            options: {
              headless: 'shell',
              ignoreDefaultArgs: true,
              args: buildSparticuzLaunchArgs({ singleProcess: false }),
              executablePath,
              userDataDir,
              env: {
                ...baseEnv,
                ...(withAlLibSuffix ? { LD_LIBRARY_PATH: withAlLibSuffix } : {}),
              },
            },
          },
        ]
      : [
          {
            label: 'sparticuz-shell-single-process',
            options: {
              headless: 'shell',
              ignoreDefaultArgs: true,
              args: buildSparticuzLaunchArgs({ singleProcess: true }),
              executablePath,
              userDataDir,
              env: {
                ...baseEnv,
                ...(withAlLibSuffix ? { LD_LIBRARY_PATH: withAlLibSuffix } : {}),
              },
            },
          },
          {
            label: 'sparticuz-shell-multi-process',
            options: {
              headless: 'shell',
              ignoreDefaultArgs: true,
              args: buildSparticuzLaunchArgs({ singleProcess: false }),
              executablePath,
              userDataDir,
              env: {
                ...baseEnv,
                ...(withAlLibSuffix ? { LD_LIBRARY_PATH: withAlLibSuffix } : {}),
              },
            },
          },
          ...(withAlLibPrefix && withAlLibPrefix !== withAlLibSuffix
            ? [
                {
                  label: 'sparticuz-shell-al2023-prefix',
                  options: {
                    headless: 'shell',
                    ignoreDefaultArgs: true,
                    args: buildSparticuzLaunchArgs({ singleProcess: true }),
                    executablePath,
                    userDataDir,
                    env: {
                      ...baseEnv,
                      LD_LIBRARY_PATH: withAlLibPrefix,
                    },
                  },
                },
              ]
            : []),
        ];

    stage = `launch-browser(${executablePath ? path.basename(executablePath) : 'none'})`;
    let browser = null;
    let lastError = null;

    for (const attempt of launchAttempts) {
      try {
        browser = await puppeteer.launch(attempt.options);
        break;
      } catch (launchError) {
        lastError = launchError;
        console.warn(`[PDF Launcher] Attempt "${attempt.label}" failed: ${launchError.message}`);
      }
    }

    if (!browser) {
      const probeDetail = constrainedHost
        ? ''
        : await probeExecutableFailure(executablePath, launchAttempts[0].options.env);
      try {
        fs.rmSync(userDataDir, { recursive: true, force: true });
      } catch {
        // Ignore cleanup errors
      }
      if (probeDetail && lastError && typeof lastError.message === 'string') {
        lastError.message = `${lastError.message}\n[${probeDetail}]`;
      }
      throw lastError || new Error('Failed to launch headless browser.');
    }

    const originalClose = browser.close.bind(browser);
    browser.close = async () => {
      try {
        await originalClose();
      } finally {
        try {
          fs.rmSync(userDataDir, { recursive: true, force: true });
        } catch {
          // Best-effort profile cleanup
        }
        safeReleaseSlot();
      }
    };

    return browser;
  } catch (err) {
    safeReleaseSlot();
    if (err && typeof err.message === 'string' && !err.message.startsWith(`[${stage}]`)) {
      err.pdfStage = stage;
    }
    throw err;
  }
};

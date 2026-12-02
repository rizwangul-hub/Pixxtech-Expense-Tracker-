import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { applyCpanelStdinGuard } from './cpanelRuntimeFix.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BACKEND_ROOT = path.resolve(__dirname, '..');

let chromiumExtractionPromise = null;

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
 * Launch a headless Puppeteer browser compatible with Windows desktop, cPanel/CloudLinux,
 * and Vercel serverless environments. Automatically isolates userDataDir and cleans it on `.close()`.
 */
export const launchPdfBrowser = async () => {
  applyCpanelStdinGuard();

  let stage = 'import-browser-deps';
  try {
    const chromium = (await import('@sparticuz/chromium')).default;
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

    stage = 'create-profile-dir';
    const userDataDir = fs.mkdtempSync(path.join(profilesBaseDir, 'chrome-'));

    const baseArgs = localExecutablePath
      ? [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-dev-shm-usage',
          '--disable-gpu',
        ]
      : [...chromium.args, '--disable-dev-shm-usage'];

    const dedupedArgs = [...new Set(baseArgs)];

    const xdgConfigHome = path.join(userDataDir, '.config');
    const xdgCacheHome = path.join(userDataDir, '.cache');
    fs.mkdirSync(xdgConfigHome, { recursive: true });
    fs.mkdirSync(xdgCacheHome, { recursive: true });

    const launchEnv = {
      ...process.env,
      HOME: process.platform === 'win32' ? process.env.HOME : userDataDir,
      XDG_CONFIG_HOME: xdgConfigHome,
      XDG_CACHE_HOME: xdgCacheHome,
    };

    if (!localExecutablePath && process.platform !== 'win32') {
      const fontsDir = path.join(extractDir, 'fonts');
      if (fs.existsSync(fontsDir)) {
        const { fontConfigDir, fontConfigFile } = createIsolatedFontconfig(userDataDir, fontsDir);
        launchEnv.FONTCONFIG_PATH = fontConfigDir;
        launchEnv.FONTCONFIG_FILE = fontConfigFile;
      }
      const alLibDir = path.join(extractDir, 'al2023', 'lib');
      if (fs.existsSync(alLibDir)) {
        launchEnv.LD_LIBRARY_PATH = process.env.LD_LIBRARY_PATH
          ? `${alLibDir}:${process.env.LD_LIBRARY_PATH}`
          : alLibDir;
      }
    }

    stage = `launch-browser(${executablePath ? path.basename(executablePath) : 'none'})`;
    let browser;
    try {
      browser = await puppeteer.launch({
        headless: true,
        args: dedupedArgs,
        executablePath,
        userDataDir,
        env: launchEnv,
      });
    } catch (launchError) {
      fs.rmSync(userDataDir, { recursive: true, force: true });
      throw launchError;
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
      }
    };

    return browser;
  } catch (err) {
    if (err && typeof err.message === 'string' && !err.message.startsWith(`[${stage}]`)) {
      err.pdfStage = stage;
    }
    throw err;
  }
};

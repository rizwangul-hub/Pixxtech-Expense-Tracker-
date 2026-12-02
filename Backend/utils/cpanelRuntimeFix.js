import { Readable } from 'node:stream';

/**
 * Guard against cPanel / LiteSpeed (`lsnode`) / Passenger file descriptor 0 collisions.
 *
 * In some shared-hosting Node wrappers, fd 0 (`process.stdin`) is bound to the listening
 * web server socket. Any library that inspects or initializes `process.stdin` can throw
 * `Error: open EEXIST`. Replacing a throwing/unusable `process.stdin` with an inert
 * Readable stream prevents runtime crashes across ESM imports and child-process tooling.
 */
export const applyCpanelStdinGuard = () => {
  const replaceWithDummyStdin = () => {
    try {
      const dummyStdin = new Readable({ read() {} });
      Object.defineProperty(process, 'stdin', {
        value: dummyStdin,
        configurable: true,
        writable: true,
      });
    } catch {
      // Ignore if host environment locked process.stdin descriptor
    }
  };

  try {
    const stdin = process.stdin;
    if (stdin && typeof stdin.on === 'function') {
      stdin.on('error', (err) => {
        if (err && (err.code === 'EEXIST' || err.code === 'ENOTCONN' || err.code === 'EBADF')) {
          replaceWithDummyStdin();
        }
      });
    }
  } catch (err) {
    replaceWithDummyStdin();
  }
};

applyCpanelStdinGuard();

import fs from 'node:fs';
import path from 'node:path';

/**
 * The project folder: the nearest folder above `from` that holds package.json.
 * The server runs from server/ in development (through tsx) and from build/server/ once compiled, so a fixed '..' would be wrong in one of them.
 */
export function findRoot(from: string): string {
  let dir = from;
  while (!fs.existsSync(path.join(dir, 'package.json'))) {
    const up = path.dirname(dir);
    if (up === dir) return from;
    dir = up;
  }
  return dir;
}

import { Directory, File, Paths } from 'expo-file-system';
import { DATA_URL } from '../api';

const CACHE_PREFIX = 'clodlog-scanner-';
const inFlight = new Map<string, Promise<File>>();

function getVersionDir(version: string): Directory {
  const dir = new Directory(Paths.cache, `${CACHE_PREFIX}${version}`);
  if (!dir.exists) {
    dir.create({ idempotent: true, intermediates: true });
  }
  return dir;
}

let cleanedOldVersions = false;

function cleanupStaleCacheDirs(activeVersion: string): void {
  if (cleanedOldVersions) return;
  cleanedOldVersions = true;
  try {
    const activeName = `${CACHE_PREFIX}${activeVersion}`;
    for (const entry of Paths.cache.list()) {
      if (
        entry instanceof Directory &&
        entry.name.startsWith(CACHE_PREFIX) &&
        entry.name !== activeName
      ) {
        entry.delete();
      }
    }
  } catch {
    // Non-fatal cache housekeeping
  }
}

/**
 * Ensures a versioned scanner asset exists locally in the app cache directory.
 * Downloads atomically via a .tmp file so partial Android downloads never corrupt cache.
 */
export function ensureCachedScannerFile(
  remoteRelPath: string,
  localFilename: string,
  version: string
): Promise<File> {
  const key = `${version}:${localFilename}`;
  const existing = inFlight.get(key);
  if (existing) return existing;

  const task = (async () => {
    cleanupStaleCacheDirs(version);
    const dir = getVersionDir(version);
    const target = new File(dir, localFilename);
    if (target.exists && target.size > 0) {
      return target;
    }

    const tmp = new File(dir, `${localFilename}.tmp`);
    if (tmp.exists) {
      tmp.delete();
    }

    const url = `${DATA_URL}${remoteRelPath}?v=${encodeURIComponent(version)}`;
    await File.downloadFileAsync(url, tmp, { idempotent: true });

    if (!tmp.exists || tmp.size <= 0) {
      throw new Error(`Downloaded empty scanner asset: ${remoteRelPath}`);
    }

    await tmp.move(target, { overwrite: true });
    return target;
  })();

  inFlight.set(key, task);
  task.finally(() => {
    if (inFlight.get(key) === task) {
      inFlight.delete(key);
    }
  });
  return task;
}

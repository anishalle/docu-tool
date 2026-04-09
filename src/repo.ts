import { existsSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

export const DOCU_DIRECTORY_NAME = ".docu-tool";
export const DOCU_DATABASE_FILE = "docu.sqlite";

function canonicalPath(path: string): string {
  const resolved = resolve(path);

  try {
    return realpathSync.native(resolved);
  } catch {
    return resolved;
  }
}

export function findRepoRoot(startDir: string): string {
  let current = canonicalPath(startDir);

  while (true) {
    if (existsSync(join(current, ".git")) || existsSync(join(current, DOCU_DIRECTORY_NAME))) {
      return current;
    }

    const parent = dirname(current);

    if (parent === current) {
      throw new Error(`Could not find a git repo or ${DOCU_DIRECTORY_NAME} directory above ${startDir}.`);
    }

    current = canonicalPath(parent);
  }
}

export function getDocuDirectory(repoRoot: string): string {
  return join(repoRoot, DOCU_DIRECTORY_NAME);
}

export function getDatabasePath(repoRoot: string): string {
  return join(getDocuDirectory(repoRoot), DOCU_DATABASE_FILE);
}

export function ensureDocuDirectory(repoRoot: string): string {
  const directory = getDocuDirectory(repoRoot);
  mkdirSync(directory, { recursive: true });
  return directory;
}

export function detectRepoName(repoRoot: string): string {
  const packageJsonPath = join(repoRoot, "package.json");

  if (existsSync(packageJsonPath)) {
    try {
      const packageJson = JSON.parse(readFileSync(packageJsonPath, "utf8")) as { name?: string };

      if (packageJson.name?.trim()) {
        return packageJson.name.trim();
      }
    } catch {
      return basename(repoRoot);
    }
  }

  return basename(repoRoot);
}

export function readOptionalFile(repoRoot: string, relativePath: string): string | null {
  const filePath = join(repoRoot, relativePath);

  if (!existsSync(filePath)) {
    return null;
  }

  return readFileSync(filePath, "utf8");
}

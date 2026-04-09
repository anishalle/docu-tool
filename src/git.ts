import { spawnSync } from "node:child_process";
import { isAbsolute, relative, resolve } from "node:path";

export interface GitSnapshot {
  head: string | null;
  dirtyPaths: string[];
}

function normalizePathSegment(path: string): string {
  return path.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/+/g, "/").replace(/\/$/, "");
}

function git(repoRoot: string, args: string[]): string | null {
  const result = spawnSync("git", ["-C", repoRoot, ...args], {
    encoding: "utf8"
  });

  if (result.status !== 0) {
    return null;
  }

  return result.stdout;
}

function parseStatusPath(rawPath: string): string[] {
  const trimmed = rawPath.trim();

  if (!trimmed) {
    return [];
  }

  if (trimmed.includes(" -> ")) {
    return trimmed
      .split(" -> ")
      .map((value) => normalizePathSegment(value.trim()))
      .filter(Boolean);
  }

  return [normalizePathSegment(trimmed)];
}

function parseStatusOutput(raw: string | null): string[] {
  if (!raw) {
    return [];
  }

  const paths = raw
    .split(/\r?\n/)
    .flatMap((line) => {
      if (line.length < 4) {
        return [];
      }

      return parseStatusPath(line.slice(3));
    })
    .filter(Boolean);

  return [...new Set(paths)].sort((left, right) => left.localeCompare(right));
}

export function normalizeSourcePaths(repoRoot: string, paths: string[] | undefined): string[] {
  const normalized = (paths ?? [])
    .map((path) => path.trim())
    .filter(Boolean)
    .map((path) => {
      const absolutePath = isAbsolute(path) ? resolve(path) : resolve(repoRoot, path);
      const repoRelativePath = normalizePathSegment(relative(repoRoot, absolutePath));

      if (!repoRelativePath || repoRelativePath === ".") {
        return "";
      }

      return repoRelativePath.startsWith("../") ? "" : repoRelativePath;
    })
    .filter(Boolean);

  return [...new Set(normalized)].sort((left, right) => left.localeCompare(right));
}

export function captureGitSnapshot(repoRoot: string): GitSnapshot | null {
  const topLevel = git(repoRoot, ["rev-parse", "--show-toplevel"]);

  if (!topLevel?.trim()) {
    return null;
  }

  const head = git(repoRoot, ["rev-parse", "HEAD"]);
  const dirtyPaths = parseStatusOutput(git(repoRoot, ["status", "--porcelain=v1", "--untracked-files=all"]));
  return { head: head?.trim() || null, dirtyPaths };
}

export function listCommittedPathsSince(repoRoot: string, baseHead: string, currentHead?: string | null): string[] {
  if (!baseHead.trim()) {
    return [];
  }

  const head = currentHead ?? git(repoRoot, ["rev-parse", "HEAD"]);

  if (!head?.trim() || head.trim() === baseHead) {
    return [];
  }

  const raw = git(repoRoot, ["diff", "--name-only", `${baseHead}..${head.trim()}`, "--"]);

  if (!raw) {
    return [];
  }

  return [...new Set(raw.split(/\r?\n/).map((line) => normalizePathSegment(line.trim())).filter(Boolean))].sort(
    (left, right) => left.localeCompare(right)
  );
}

export function matchesSourcePath(changedPath: string, sourcePath: string): boolean {
  const normalizedChangedPath = normalizePathSegment(changedPath);
  const normalizedSourcePath = normalizePathSegment(sourcePath);

  if (!normalizedChangedPath || !normalizedSourcePath) {
    return false;
  }

  return (
    normalizedChangedPath === normalizedSourcePath ||
    normalizedChangedPath.startsWith(`${normalizedSourcePath}/`) ||
    normalizedSourcePath.startsWith(`${normalizedChangedPath}/`)
  );
}

import type { Branch, Commit } from "./model.ts";

export interface LocalRepository {
  id: string;
  name: string;
  path: string;
  head: string | null;
  currentBranch: string | null;
  branches: Branch[];
  commits: Commit[];
  hasMore: boolean;
  limit: number;
  loadedAt: string;
}
export interface GitFile {
  name: string;
  added: number | null;
  removed: number | null;
}
export interface GitCommitFiles {
  files: GitFile[];
  truncated: boolean;
}
export interface GitPatch {
  patch: string;
  truncated: boolean;
}

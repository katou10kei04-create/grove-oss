import type { Commit } from "./model.ts";
export type GitHubMode = "mock" | "live";
export type AuthPhase =
  "disconnected" | "pending" | "connected" | "expired" | "denied" | "error";
export interface GitHubAuth {
  phase: AuthPhase;
  mode: GitHubMode | null;
  liveConfigured: boolean;
  code?: string;
  verificationUri?: string;
  expiresAt?: number;
  pollAfterMs?: number;
  message?: string;
  installationUrl?: string;
  retryAt?: number;
}
export interface GitHubFault {
  code: string;
  message: string;
  retryAt?: number;
}
export interface GitHubResult<T> {
  ttlMs?: number;
  data: T;
  source: GitHubMode;
  fetchedAt: number;
  cached: boolean;
  stale: boolean;
  nextPage: number | null;
  error?: GitHubFault;
}
export interface Installation {
  id: number;
  account: string;
  suspended: boolean;
}
export interface GitHubRepo {
  id: number;
  fullName: string;
  description: string;
  private: boolean;
  defaultBranch: string;
  url: string;
  archived: boolean;
}
export interface GitHubBranch {
  name: string;
  sha: string;
  protected: boolean;
}
export interface GitHubCommit {
  sha: string;
  title: string;
  message: string;
  author: string;
  date: string;
  parents: string[];
  url: string;
  files?: {
    name: string;
    additions: number;
    deletions: number;
    patch?: string;
  }[];
}
export interface GitHubPR {
  number: number;
  title: string;
  body: string;
  state: string;
  draft: boolean;
  merged: boolean;
  author: string;
  updatedAt: string;
  headSha: string;
  baseSha: string;
  headRef: string;
  baseRef: string;
  url: string;
  reviewers: string[];
  labels: string[];
  additions?: number;
  deletions?: number;
  changedFiles?: number;
}
export interface GitHubReview {
  id: number;
  author: string;
  state: string;
  body: string;
  submittedAt: string;
  commitSha: string;
}
export interface GitHubComment {
  id: number;
  author: string;
  body: string;
  createdAt: string;
  path?: string;
  line?: number;
}
export interface GitHubRun {
  id: number;
  name: string;
  number: number;
  title: string;
  status: string;
  conclusion: string | null;
  headSha: string;
  branch: string;
  updatedAt: string;
  event: string;
  url: string;
}
export interface GitHubJob {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  steps: { name: string; status: string; conclusion: string | null }[];
}
export interface GitHubLog {
  text: string;
  truncated: boolean;
}
export interface GitHubGraph {
  commits: Commit[];
}

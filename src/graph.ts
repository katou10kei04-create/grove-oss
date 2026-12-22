import type { Commit } from "./model.ts";
export function assignLanes(commits: Commit[]): Commit[] {
  const pending: (string | null)[] = [];
  const place = (id: string, preferred?: number) => {
    if (pending.includes(id)) return;
    const free =
      preferred !== undefined && !pending[preferred]
        ? preferred
        : pending.indexOf(null);
    pending[free < 0 ? pending.length : free] = id;
  };
  return commits.map((commit) => {
    place(commit.id);
    const lane = pending.indexOf(commit.id);
    pending[lane] = null;
    commit.parents.forEach((parent, i) =>
      place(parent, i === 0 ? lane : undefined),
    );
    return { ...commit, lane, branch: `lane-${lane}` };
  });
}

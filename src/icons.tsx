import type { CSSProperties } from "react";

export type IconName =
  | "flow"
  | "pr"
  | "play"
  | "search"
  | "chevron"
  | "check"
  | "close"
  | "clock"
  | "branch"
  | "commit"
  | "file"
  | "copy"
  | "code"
  | "info"
  | "sliders"
  | "eye"
  | "repo"
  | "lock"
  | "minus"
  | "plus"
  | "merge"
  | "tag"
  | "list"
  | "leaf"
  | "help"
  | "expand";
const paths: Record<IconName, React.ReactNode> = {
  flow: <path d="M5 20H11V11L18 4M11 11 4 4M16 16H20V20H16Z" />,
  pr: <path d="M5 20V4M19 20V13L12 6H9M12 3 9 6 12 9M3 20H7M17 20H21" />,
  play: <path d="M6 3 21 12 6 21Z" />,
  search: (
    <>
      <circle cx="9" cy="9" r="6" />
      <path d="M13.5 13.5 21 21" />
    </>
  ),
  chevron: <path d="M8 4 16 12 8 20" />,
  check: <path d="M3 13 9 19 21 5" />,
  close: <path d="M5 5 19 19M19 5 5 19" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="9.5" />
      <path d="M12 5V12H17" />
    </>
  ),
  branch: <path d="M6 21V3M6 16H10L18 8V3M3 3H9M15 3H21" />,
  commit: <path d="M2 12H6L12 6 18 12 12 18 6 12M18 12H22" />,
  file: <path d="M5 2H14L19 7V22H5ZM14 2V7H19M9 12H15M9 16H13" />,
  copy: <path d="M8 8H20V21H8ZM4 16V3H15" />,
  code: <path d="M6 7 2 12 6 17M18 7 22 12 18 17M14 3 10 21" />,
  info: (
    <>
      <circle cx="12" cy="12" r="9.5" />
      <path d="M10 11H12V17M10 17H14M12 7V7.5" />
    </>
  ),
  sliders: <path d="M3 7H8M12 7H21M8 4H12V10H8ZM3 17H13M17 17H21M13 14H17V20H13Z" />,
  eye: (
    <>
      <path d="M2 12 8 6H16L22 12 16 18H8Z" />
      <circle cx="12" cy="12" r="2.5" />
    </>
  ),
  repo: <path d="M4 3H20V18H4V3ZM8 3V18M11 8H16M4 18V21H19" />,
  lock: <path d="M4 10H20V21H4ZM7 10V6L10 3H14L17 6V10M12 14V17" />,
  minus: <path d="M4 12H20" />,
  plus: <path d="M4 12H20M12 4V20" />,
  merge: <path d="M4 4V7L12 15V21M20 4V7L12 15M2 4H6M18 4H22" />,
  tag: <path d="M3 4H12L21 13 13 21 3 11ZM7 8H8" />,
  list: <path d="M4 5H5M4 12H5M4 19H5M10 5H21M10 12H21M10 19H21" />,
  leaf: <path d="M5 17V10L12 3H21V11L14 18H6M3 21 15 9" />,
  help: (
    <>
      <circle cx="12" cy="12" r="9.5" />
      <path d="M8 9Q8 6 12 6T16 9Q16 11 12 13V14M12 17V17.5" />
    </>
  ),
  expand: <path d="M4 10V4H10M14 4H20V10M20 14V20H14M10 20H4V14" />,
};
export function Icon({
  name,
  size = 18,
  className = "",
  style,
}: {
  name: IconName;
  size?: number;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      style={style}
    >
      {paths[name]}
    </svg>
  );
}

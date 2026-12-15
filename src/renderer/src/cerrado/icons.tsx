import type { ReactElement } from 'react'

const paths = {
  folder: <path d="M2.5 5.5a1 1 0 0 1 1-1h4l1.8 2h7.2a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1h-13a1 1 0 0 1-1-1z" />,
  bell: <><path d="M5 13.5V9a5 5 0 0 1 10 0v4.5l1.5 1.5h-13z" /><path d="M8.5 17a1.6 1.6 0 0 0 3 0" /></>,
  gear: <><circle cx="10" cy="10" r="2.6" /><path d="M10 2.2v2.4M10 15.4v2.4M2.2 10h2.4M15.4 10h2.4M4.5 4.5l1.7 1.7M13.8 13.8l1.7 1.7M4.5 15.5l1.7-1.7M13.8 6.2l1.7-1.7" /><circle cx="10" cy="10" r="5.4" /></>,
  activity: <path d="M2.5 10.5h3.2l2.2-6 4 11 2.2-5h3.4" />,
  chat: <path d="M3 4.5h14v9H8.5L5 16.5v-3H3z" />,
  terminal: <><rect x="2.5" y="4" width="15" height="12" rx="1.5" /><path d="m5.5 7.5 3 2.5-3 2.5M10.5 13h4" /></>,
  code: <path d="m6.5 6-4 4 4 4M13.5 6l4 4-4 4M11.5 4l-3 12" />,
  more: <g fill="currentColor" stroke="none"><circle cx="10" cy="4.5" r="1.5" /><circle cx="10" cy="10" r="1.5" /><circle cx="10" cy="15.5" r="1.5" /></g>,
  down: <path d="m5 7.5 5 5 5-5" />, right: <path d="m7.5 5 5 5-5 5" />,
  board: <><rect x="2.5" y="4" width="15" height="12" rx="1.5" /><path d="M7.5 4v12M12.5 4v12" /></>,
  idea: <><path d="M7.5 13.5c0-1.6-2-2.6-2-5a4.5 4.5 0 0 1 9 0c0 2.4-2 3.4-2 5z" /><path d="M8 16h4M9 18h2" /></>,
  play: <path d="M6 4.5v11l9-5.5z" />, diamond: <path d="m10 3.5 6.5 6.5-6.5 6.5L3.5 10z" />,
  clock: <><circle cx="10" cy="10" r="7" /><path d="M10 6v4l2.8 1.8" /></>,
  done: <><circle cx="10" cy="10" r="7" /><path d="m6.8 10.2 2.2 2.2 4.2-4.6" /></>,
  check: <path d="m4 10.5 4 4 8-9" />, cross: <path d="m5 5 10 10M15 5 5 15" />,
  pencil: <path d="m4 16 .8-3.6L13.6 3.6l2.8 2.8-8.8 8.8zM11.8 5.4l2.8 2.8" />,
  file: <><path d="M5 2.5h6.5L15 6v11.5H5z" /><path d="M11 2.5V6.5h4M7.5 10h5M7.5 13h5" /></>,
  clip: <path d="m15.5 9.5-6 6a3.6 3.6 0 0 1-5-5l6.6-6.6a2.4 2.4 0 0 1 3.4 3.4l-6.4 6.4a1.2 1.2 0 0 1-1.7-1.7l5.6-5.6" />,
  send: <path d="M3 4l14.5 6L3 16l2.8-6zM5.8 10h6" />,
  expand: <path d="M11.5 3.5h5v5M16.5 3.5l-5.5 5.5M8.5 16.5h-5v-5M3.5 16.5 9 11" />,
  office: <><rect x="3" y="6.5" width="14" height="10" rx="1.2" /><path d="M7.5 6.5v-3h5v3M3 11h14" /></>
} satisfies Record<string, ReactElement>

export type IconName = keyof typeof paths
export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return <svg viewBox="0 0 20 20" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{paths[name]}</svg>
}

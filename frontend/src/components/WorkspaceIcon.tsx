const paths = {
  home: "m3 10 9-7 9 7v9a2 2 0 0 1-2 2h-5v-7h-4v7H5a2 2 0 0 1-2-2Z",
  draft: "M20 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h6 M9 15l1-4 8-8a2.12 2.12 0 0 1 3 3l-8 8-4 1Z M16 5l3 3",
  events: "M3 14h5l2 3h4l2-3h5 M3 14l3-9h12l3 9v5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1Z M9 10h6",
  book: "M12 6q-5-3-10-1v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14",
  experiment: "M9 3h6 M10 3v7L4 19q-1 2 1.5 2h13Q21 21 20 19l-6-9V3 M8 14q2-1 4 0t4 0",
  class: "m2 9 10-5 10 5-10 5-10-5Z M6 11v6q6 5 12 0v-6 M22 9v7",
  help: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z M9 9a3 3 0 1 1 4 3c-1 .4-1 1-1 2 M12 17h.01",
  modules: "M3 4h7v7H3z M14 14h7v7h-7z M3 15h7v6H3z M17.5 3v7 M14 6.5h7",
  settings: "M3 7h10m5 0h3M3 17h3m5 0h10M18 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0ZM11 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z",
  terminal: "M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z M7 9l3 3-3 3m6 0h4",
  account: "M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z M4 21a8 6 0 0 1 16 0",
  logout: "M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5 M10 12h11m-4-4 4 4-4 4",
  arrow: "M4 12h16m-6-6 6 6-6 6",
  next: "m9 6 6 6-6 6",
  menu: "M3 6h18M3 12h18M3 18h18",
  close: "M6 6l12 12 M6 18 18 6",
  device: "M5 4h14a1 1 0 0 1 1 1v11H4V5a1 1 0 0 1 1-1Z M2 19h20",
  plus: "M12 5v14 M5 12h14",
  lese: "M10 4c.7 6.1 2.2 7.7 8 9-5.8 1.2-7.3 2.9-8 9-.8-6.1-2.3-7.8-8-9 5.7-1.3 7.2-2.9 8-9ZM19 2v6m-3-3h6",
  check: "m4 12 5 5L20 6",
  file: "M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8Z M14 3v5h5M9 12h6M9 16h4",
  download: "M12 3v12m-5-5 5 5 5-5M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4",
};

export type IconName = keyof typeof paths;

export default function WorkspaceIcon({ name, size = 19 }: { name: IconName; size?: number }) {
  return <svg className="workspace-icon" aria-hidden="true" focusable="false" width={size} height={size}
    viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[name]} />
  </svg>;
}

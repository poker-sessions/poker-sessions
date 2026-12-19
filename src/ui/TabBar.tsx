const TABS: [string, string, string][] = [
  ['', 'Sessions', 'M4 6h16M4 12h16M4 18h16'],
  ['live', 'Live', 'M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z'],
  ['stats', 'Stats', 'M4 20V10M10 20V4M16 20v-7M22 20H2'],
  ['import', 'Import', 'M12 3v12M7 10l5 5 5-5M4 21h16'],
  ['settings', 'Settings', 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12l2-1-1-3-2 .2-1.5-1.5L16.7 5l-3-1-1 2h-1.4l-1-2-3 1 .2 2.2L6 8.2 4 8l-1 3 2 1v1.4l-2 1 1 3 2-.2 1.5 1.5L7.3 21l3 1 1-2h1.4l1 2 3-1-.2-2.2 1.5-1.5 2 .2 1-3-2-1z'],
];

export function TabBar({ active, live }: { active: string; live: boolean }) {
  return (
    <nav class="tabbar">
      {TABS.map(([path, label, d]) => (
        <a href={`#/${path}`} class={'tab' + (active === path || (path === '' && active === 'session') ? ' on' : '')}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>
          <span>{label}</span>
          {path === 'live' && live && <span class="tab-dot" />}
        </a>
      ))}
    </nav>
  );
}

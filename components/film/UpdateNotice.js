import { useEffect, useState } from 'react';

const EVERY_MS = 6 * 60 * 60 * 1000;

// A link to GitHub, there only while a newer version is. A check that fails (offline, say) is in the
// network log and does not disturb the film.
export const UpdateNotice = ({ color }) => {
  const [update, setUpdate] = useState(null);
  useEffect(() => {
    const check = () => fetch('/api/film/update').then((r) => (r.ok ? r.json() : null)).then((u) => { if (u) setUpdate(u); }).catch(() => {});
    check();
    const timer = setInterval(check, EVERY_MS);
    return () => clearInterval(timer);
  }, []);
  if (!update?.available) return null;
  return (
    <a data-update href={update.url} target="_blank" rel="noreferrer" title={`You have ${update.current}. Version ${update.latest} is on GitHub.`} style={{ marginLeft: 'auto', color, fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap', textDecoration: 'none' }}>
      Update available · {update.latest}
    </a>
  );
};

import fs from 'fs';
import path from 'path';
import { useEffect, useState } from 'react';
import Head from 'next/head';

// FILMBLOCK'S PAGE: the 3D editor on its own, which the FilmBlock tab shows in a frame. The tab puts
// what the editor needs of the film on the frame, as `filmblock`, before the page loads.
export const getStaticProps = () => {
  const read = (name) => fs.readFileSync(path.join(process.cwd(), 'utils/film/filmblock', name), 'utf8');
  return { props: { body: read('page.html'), css: read('page.css') } };
};

let started = false;

export default function FilmBlockPage({ body, css }) {
  const [problem, setProblem] = useState('');
  useEffect(() => {
    const host = window.frameElement?.filmblock;
    if (!host) { setProblem('Open FilmBlock from the FilmAgent tab.'); return; }
    // React asks twice in development; code changed under a running editor loads the page again.
    if (started) return;
    started = true;
    const page = document.documentElement.dataset;
    if (page.editor) { window.location.reload(); return; }
    page.editor = 'started';
    import('../utils/film/filmblock/editor').then(({ startEditor }) => host.ready(startEditor(host))).catch((e) => setProblem(e.message || String(e)));
  }, []);
  return (
    <>
      <Head><title>FilmBlock</title></Head>
      <style dangerouslySetInnerHTML={{ __html: css }} />
      {problem && <p role="alert" style={{ position: 'fixed', inset: 0, zIndex: 50, display: 'grid', placeItems: 'center', margin: 0, background: '#0e0f12', color: '#eceae6', fontSize: 15 }}>{problem}</p>}
      <Editor body={body} />
    </>
  );
}

// The editor's own markup: it is written once and the editor changes it from there.
const Editor = ({ body }) => {
  const [html] = useState({ __html: body });
  return <div id="filmblock" suppressHydrationWarning dangerouslySetInnerHTML={html} />;
};

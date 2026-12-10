// A PDF dropped into the session becomes one picture per page, each uploaded like any attached
// image and labelled with the PDF's name and its page number.

const PAGE_WIDTH = 1600; // pixels across a page: enough to read a comic panel's lettering

export const isPdf = (file) => file?.type === 'application/pdf' || /\.pdf$/i.test(file?.name || '');

export const pageLabel = (fileName, page) => `${String(fileName || 'PDF').replace(/\.pdf$/i, '')} · page ${page}`;

// → [{ name, data_url }] in page order. onPage(done, total) reports progress.
export const pdfToPages = async (file, { onPage } = {}) => {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
  let doc;
  try {
    doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  } catch (e) {
    throw new Error(`Could not open ${file.name}: ${e.message || e}`);
  }
  const pages = [];
  for (let n = 1; n <= doc.numPages; n += 1) {
    const page = await doc.getPage(n);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: PAGE_WIDTH / base.width });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    await page.render({ canvas, canvasContext: canvas.getContext('2d'), viewport }).promise;
    pages.push({ name: pageLabel(file.name, n), data_url: canvas.toDataURL('image/jpeg', 0.9) });
    page.cleanup();
    onPage?.(n, doc.numPages);
  }
  await doc.destroy();
  return pages;
};

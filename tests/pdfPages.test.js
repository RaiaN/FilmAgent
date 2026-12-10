// A PDF dropped into the session goes up as one picture per page, labelled with its name and page.
const { isPdf, pageLabel } = require('../utils/film/pdfPages');

describe('a PDF in the session', () => {
  test.each([
    [{ name: 'Akanni volume 01.pdf', type: 'application/pdf' }, true],
    [{ name: 'BOOK.PDF', type: '' }, true],
    [{ name: 'page.png', type: 'image/png' }, false],
    [{ name: 'clip.mp4', type: 'video/mp4' }, false],
  ])('is told apart from pictures and clips: %j', (file, pdf) => expect(isPdf(file)).toBe(pdf));

  test('each page is labelled with the PDF\'s name and its page number', () => {
    expect(pageLabel('Akanni volume 01 November edit.pdf', 7)).toBe('Akanni volume 01 November edit · page 7');
    expect(pageLabel('BOOK.PDF', 12)).toBe('BOOK · page 12');
  });
});

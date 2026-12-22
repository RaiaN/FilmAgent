export const REPO_URL = 'https://github.com/RaiaN/FilmAgent';

// Is version a higher than b? Both are three numbers, e.g. 2.10.0.
export const isNewer = (a, b) => {
  const [x, y] = [a, b].map((v) => {
    if (!/^\d+\.\d+\.\d+$/.test(v)) throw new Error(`"${v}" is not a version number.`);
    return v.split('.').map(Number);
  });
  const i = x.findIndex((n, k) => n !== y[k]);
  return i >= 0 && x[i] > y[i];
};

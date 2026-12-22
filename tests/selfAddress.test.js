// The app calls itself on the port it listens on, whatever address the visitor typed.
const { selfOf } = require('../utils/server/self');

test('the address is the one the request came in on, not the name in it', () => {
  const at = (localAddress) => selfOf({ headers: { host: 'film.example.com' }, socket: { localAddress, localPort: 8080 } });
  expect(at('::ffff:10.0.0.4')).toBe('http://10.0.0.4:8080');
  expect(at('127.0.0.1')).toBe('http://127.0.0.1:8080');
  expect(at('::1')).toBe('http://[::1]:8080');
});

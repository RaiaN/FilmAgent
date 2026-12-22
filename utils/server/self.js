// Where this server reaches itself: the address and port the request came in on, whatever name or proxy
// the visitor used to get here. Read it as the request arrives: a closed one no longer has it.
export const selfOf = (req) => {
  const { localAddress, localPort } = req.socket;
  const at = String(localAddress).replace(/^::ffff:/, '');
  return `http://${at.includes(':') ? `[${at}]` : at}:${localPort}`;
};

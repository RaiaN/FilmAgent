// MODEL CALLS RUN LONG. A planner thinking at high effort, or an image or video request, can take
// longer than the five minutes Node's fetch waits for an answer; the call then fails as "fetch
// failed" while the work goes on at Ark. Every server-side fetch in this process waits up to
// fifteen minutes instead. The routes that call models import this once.
import { Agent, setGlobalDispatcher } from 'undici';

export const LONG_CALL_MS = 15 * 60 * 1000;

if (!globalThis.filmLongCalls) {
  setGlobalDispatcher(new Agent({ headersTimeout: LONG_CALL_MS, bodyTimeout: LONG_CALL_MS }));
  globalThis.filmLongCalls = true;
}

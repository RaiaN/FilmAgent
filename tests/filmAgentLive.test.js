/** @jest-environment node */
// THE WHOLE WAY, LIVE: a director brings a script, and the FilmAgent session takes it to shots,
// plates and takes. Nothing here is faked: the running app, its agent process, the planner and the
// renders are the real ones, and every check reads the film or the bytes of what was made.
// It makes a new film in the cloud and renders, so it runs only when asked:
//   FILM_E2E=1 npx jest tests/filmAgentLive.test.js        (the app must be running; FILM_TOOLS_URL names it)

const BASE = process.env.FILM_TOOLS_URL || 'http://localhost:3000';
const live = process.env.FILM_E2E ? describe : describe.skip;

const MINUTE = 60 * 1000;
const TURN_LIMIT_MS = 45 * MINUTE;
const RENDERS_LIMIT_MS = 20 * MINUTE;
const POLL_MS = 5000;
const SHOT_SECONDS = 12;
const FILM_SECONDS = 60;
const TAKE_SECONDS = 30;

// The director's script. Seven beats of a closed story (once there was · every day · but one day ·
// because of that, three times · and since then) in four shots: setting, crisis, climax, resolution.
const SCRIPT = `EXT. NEO-JAKARTA, SEA WALL STREET - NIGHT

Once there was SARI, 24, a courier in a patched orange rain jacket, in a city that sits below the sea. A concrete sea wall towers over a narrow street of stacked houses, tangled cables and neon signs in Indonesian. Every day she rides her electric scooter along the foot of the wall with a crate of battery cells strapped behind her, past warung stalls and laundry lines, rain on her visor.

EXT. FLOODED NIGHT MARKET - NIGHT

But one day the tide sirens wail and every sign in the market turns red: a countdown, 09:59, falling. The pump station has lost its core cell and the wall gates will open to the sea. Because of that Sari pulls one glowing blue cell from her crate, holds it to her chest and rides straight into the market as vendors drag their carts to higher ground and brown water spreads between the stalls.

INT. PUMP STATION - NIGHT

Because of that the water takes her scooter at the station door and she runs, knee deep, down a corridor of dead machines lit by red emergency lamps, the countdown on the wall at 00:07. Because of that she reaches the core, an empty socket ringed with dark lights, and slams the blue cell into it with both hands. The lamps turn white. The great pumps shudder and roar.

EXT. NEO-JAKARTA, SEA WALL STREET - DAWN

And since then the street is dry at dawn. The signs glow soft green, paper lanterns hang over the reopened stalls, and Sari rides slowly along the wall, the empty crate behind her, lifting one hand to the children who run beside her scooter.
`;
const HEADINGS = SCRIPT.split('\n').filter((line) => /^(INT|EXT)\. /.test(line));

const tool = async (name, args) => {
  const res = await fetch(`${BASE}/api/film/tools`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tool: name, args }) });
  const out = await res.json();
  if (!res.ok) throw new Error(out.error || `${name} answered ${res.status}`);
  return out;
};
const session = async (project, after) => {
  const res = await fetch(`${BASE}/api/film/session?project=${encodeURIComponent(project)}&after=${after}`);
  const out = await res.json();
  if (!res.ok) throw new Error(out.error || `The session answered ${res.status}`);
  return out;
};
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });

// One message from the director, and everything the session did until the agent was idle again.
const say = async (project, text) => {
  // the session keeps every event; the ones before this message are not this turn's
  const from = (await session(project, 0)).events.length;
  const res = await fetch(`${BASE}/api/film/session`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'say', project, text }) });
  const sent = await res.json();
  if (!res.ok) throw new Error(sent.error || `Saying it answered ${res.status}`);
  const events = [];
  for (const until = Date.now() + TURN_LIMIT_MS; Date.now() < until;) {
    // eslint-disable-next-line no-await-in-loop
    await pause(POLL_MS);
    // eslint-disable-next-line no-await-in-loop
    events.push(...(await session(project, from + events.length)).events);
    if (events.some((e) => e.type === 'idle')) {
      const turn = {
        tools: events.filter((e) => e.type === 'step').map((e) => e.tool),
        said: events.filter((e) => e.type === 'text').map((e) => e.text),
        errors: events.filter((e) => e.type === 'error' || e.type === 'halted').map((e) => e.text),
      };
      console.log(`> ${text}\n${turn.tools.join(' · ')}\n${turn.said.join('\n')}`);
      return turn;
    }
  }
  throw new Error(`The agent was still working ${TURN_LIMIT_MS / MINUTE} minutes after "${text}".`);
};

// Renders land by themselves; the film is read until none is running.
const settled = async (project) => {
  for (const until = Date.now() + RENDERS_LIMIT_MS; Date.now() < until;) {
    // eslint-disable-next-line no-await-in-loop
    const film = await tool('results', { project });
    if (!film.results.some((r) => r.status === 'running')) return film;
    // eslint-disable-next-line no-await-in-loop
    await pause(POLL_MS);
  }
  throw new Error(`Renders were still running after ${RENDERS_LIMIT_MS / MINUTE} minutes.`);
};

const bytesOf = async (url) => {
  const res = await fetch(url.startsWith('/') ? BASE + url : url);
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
};
const isPicture = (b) => b.subarray(0, 2).toString('hex') === 'ffd8' || b.subarray(0, 4).toString('hex') === '89504e47' || b.subarray(8, 12).toString('latin1') === 'WEBP';
const isMovie = (b) => b.subarray(4, 8).toString('latin1') === 'ftyp';
// A movie file says how long it is in its own header (the mvhd box): duration over timescale.
const movieSeconds = (b) => {
  const at = b.indexOf('mvhd', 0, 'latin1');
  if (at < 0) throw new Error('The file has no movie header.');
  const long = b[at + 4] === 1;
  const timescale = b.readUInt32BE(at + (long ? 24 : 16));
  const duration = long ? Number(b.readBigUInt64BE(at + 28)) : b.readUInt32BE(at + 20);
  return duration / timescale;
};
const FINISHED = (r) => !['running', 'failed', 'rejected'].includes(r.status);

live('a director\'s script becomes shots, plates and takes through the FilmAgent session', () => {
  const project = `film-${Date.now().toString(36)}`;
  let shots = [];

  test('the script is the director\'s, kept word for word', async () => {
    await tool('ensure_project', { project, name: 'Ten Minutes to the Tide' });
    await tool('set_script', { project, script: SCRIPT });
    const film = await tool('results', { project });
    expect(film.studio.script).toBe(SCRIPT);
    expect(film.shots).toEqual([]);
    console.log(`The film is ${project}.`);
  }, 5 * MINUTE);

  test('the breakdown gives one shot for each heading of the script, in its order', async () => {
    const turn = await say(project, `Break down the script. Every shot is ${SHOT_SECONDS} seconds.`);
    expect(turn.errors).toEqual([]);
    expect(turn.tools).toContain('shot_list');
    const film = await settled(project);
    shots = film.shots.filter((s) => s.planned);
    expect(shots).toHaveLength(HEADINGS.length);
    expect(new Set(shots.map((s) => s.code)).size).toBe(shots.length);
    expect(film.studio.script).toBe(SCRIPT);
    const listed = (await tool('list_project', { project })).shots;
    shots.forEach((s) => {
      const line = listed.find((x) => x.shot === s.code);
      expect(line.seconds).toBeGreaterThan(0);
      expect(line.seconds).toBeLessThanOrEqual(TAKE_SECONDS);
    });
    expect(listed.reduce((sum, x) => sum + x.seconds, 0)).toBeLessThanOrEqual(FILM_SECONDS);
  }, TURN_LIMIT_MS + RENDERS_LIMIT_MS + MINUTE);

  test('everyone and every place of the film has a plate that is a real picture', async () => {
    const turn = await say(project, 'Make the plates for the cast and the places of this film.');
    expect(turn.errors).toEqual([]);
    const film = await settled(project);
    const world = (await tool('list_project', { project })).cast_and_world;
    const people = world.filter((e) => e.kind === 'character');
    const places = world.filter((e) => e.kind === 'location');
    expect(people.length).toBeGreaterThan(0);
    expect(places.length).toBeGreaterThan(0);
    for (const entry of [...people, ...places]) {
      const plate = film.results.find((r) => r.name === entry.plate);
      expect({ name: entry.name, plate: plate?.type, made: !!plate && FINISHED(plate) }).toEqual({ name: entry.name, plate: 'image', made: true });
      // eslint-disable-next-line no-await-in-loop
      expect(isPicture(await bytesOf(plate.url))).toBe(true);
    }
  }, TURN_LIMIT_MS + RENDERS_LIMIT_MS + MINUTE);

  test('every shot has a take that plays, and the film is a minute at most', async () => {
    const turn = await say(project, 'Make a draft take of every shot, from its own text and with its plates.');
    expect(turn.errors).toEqual([]);
    expect(turn.tools.filter((t) => t === 'generate_video').length).toBeGreaterThanOrEqual(shots.length);
    const film = await settled(project);
    let total = 0;
    for (const shot of shots) {
      const takes = film.results.filter((r) => r.type === 'video' && r.shot === shot.code && FINISHED(r));
      expect({ shot: shot.code, takes: takes.length > 0 }).toEqual({ shot: shot.code, takes: true });
      // the take the cut uses: the newest finished one, nobody picked
      const take = takes.reduce((a, b) => (b.at > a.at ? b : a));
      // eslint-disable-next-line no-await-in-loop
      const file = await bytesOf(take.url);
      expect(isMovie(file)).toBe(true);
      const seconds = movieSeconds(file);
      expect(seconds).toBeGreaterThan(1);
      expect(seconds).toBeLessThanOrEqual(TAKE_SECONDS + 0.5);
      total += seconds;
    }
    expect(total).toBeLessThanOrEqual(FILM_SECONDS + 0.5);
    console.log(`The film is ${project}: ${shots.length} shots, ${total.toFixed(1)} s.`);
  }, TURN_LIMIT_MS + RENDERS_LIMIT_MS + MINUTE);
});

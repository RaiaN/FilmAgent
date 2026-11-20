# FilmAgent

FilmAgent is an AI co-pilot for filmmakers. It covers screenwriting, asset generation, specialized AI skills and shot editing, and takes the existing project into account. You work in natural language and with precise editing.

It runs on BytePlus ModelArk models: Seedance for video, Seedream for images, Seed for planning and Seed Audio for sound.

<img src="docs/media/filmagent.jpg" alt="FilmAgent: the session on the left, the film's generations on the right">

## What you can do

- **Write.** An idea becomes a screenplay, then a shot list with scenes, shots and who and where each one needs.
- **Build assets.** Cast, locations and props are drawn as plates and reused in every shot. Variations change the outfit, angle or light and keep the identity.
- **Plan.** Storyboards from a brief, and previz: a top-down blocking schematic, then an animatic.
- **Shoot.** Seedance 2.5 takes of 5 to 30 seconds with sound. Drafts render at 480p; the take you pick is finished at 1080p.
- **Edit.** A note changes a finished take and keeps its framing and timing. Draw on a picture to say where.
- **Cut.** Picked takes are assembled into the film.

<img src="docs/media/scenarios.jpg" alt="Scenarios: video editing, cinematic video generation, previz, asset generation, storyboarding, directing, audio design">

## Three ways to work on one film

| | |
|---|---|
| **FilmAgent** | Ask in words; the agent does the work and reports. |
| **Studio** | The same film, stage by stage: Script, Cast & World, Scenes, Cut. |
| **Canvas** | Card-by-card control of a single shot, edit, storyboard, previz or sound. |

All three open the same cloud project, so work started in chat can be finished by hand.

## The harness

FilmAgent is an agent loop built on Pi, a minimal harness framework. There is no fixed pipeline. For each request the planner model chooses a film tool, reads what came back (including frames of every picture and take), and chooses the next step until it can report.

<img src="docs/media/filmagent-video.jpg" alt="FilmAgent video generation: the request, the steps, three takes, the pick">

- **Tools.** 30 film tools: screenplay, shot list, cast, variations, storyboard, previz, video, edit, finish, assemble. Each returns a named result (R for pictures, T for takes) that you can refer to in the next message.
- **Skills.** Every prompt is a plain file under [`skills/`](skills): each model's prompt-writing spec, each tool's prompts and the agent's own method. Edit them or add your own.
- **Project context.** The cloud film is the memory: script, shots, plates and takes. The agent reads only what a step needs.
- **Run rules.** Checks in code that hold whatever the model decides: up to 60 tool calls per request, a render's prompt must come from the prompt-writing step, and a failed render is reported with its reason and not retried silently.
- **You decide.** Every step shows as it happens. You can add a note while it works, stop it, and pick or reject results.

<img src="docs/media/filmagent-edit.jpg" alt="FilmAgent editing a take from a note">

## Models

| | |
|---|---|
| Video | Seedance 2.5 (30 s takes, 480p drafts, 1080p finals; 4K with Seedance 2.5 Premium). Seedance 2.0, Fast and Mini are optional. |
| Images | Seedream 5.0 Pro by default; Seedream 5.5 and 5.0 Lite selectable. |
| Planner | Seed 2.1 Turbo by default; Seed 2.0 Pro and Seed-Evolving selectable. |
| Sound | Seed Audio 1.0 (Canvas Audio agent). Seedance takes come with their own sound. |

Each model slot is an environment variable. An empty slot is an error that names its variable; nothing falls back to another model.

## Run it

Needs Node 18+ and a BytePlus ModelArk account with a TOS bucket.

```bash
git clone git@github.com:RaiaN/FilmAgent.git && cd FilmAgent
npm install
cp .env.example .env.local
NODE_USE_SYSTEM_CA=1 npm run dev
```

Fill in `.env.local` before starting: the ModelArk API key and base URL, the model slots, and the TOS keys, bucket and region. [`.env.example`](.env.example) explains each one. Projects and media are stored in the TOS bucket.

Open http://localhost:3000. Deploying for a team: [DEPLOYMENT.md](DEPLOYMENT.md).

## Canvas agents

<img src="docs/media/cast-world.png" alt="Cast & World: identity plates for every character, place and prop">
<img src="docs/media/character-variations.png" alt="Character Variations: new looks, same face">
<img src="docs/media/location-variations.png" alt="Location Variations: one place, every angle and hour">
<img src="docs/media/storyboard.png" alt="Storyboard: one row per shot, with its opening frame">
<img src="docs/media/previz.png" alt="Previz: blocking schematic and animatic">
<img src="docs/media/shot.png" alt="Shot: prompt and references in, takes out">
<img src="docs/media/video-edit.png" alt="Video Edit: keep the shot, change what you name">
<img src="docs/media/audio.png" alt="Audio: dialogue, ambience and effects from one prompt">
<img src="docs/media/final-cut.png" alt="Final Cut: pick takes, render the film">

<sub>The Canvas images are illustrations drawn in code: `npx electron docs/art/render.js`</sub>

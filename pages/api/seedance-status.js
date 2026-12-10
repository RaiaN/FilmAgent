import { getEndpointUrl, ARK_KEY_MISSING } from '../../utils/config';
import { arkKey } from '../../utils/server/cloudKeys';
import { checkInUrl as storeCheckInUrl } from '../../utils/server/mediaStore';
import { createLandOnce } from '../../utils/server/landOnce';
import '../../utils/server/longCalls';

// Check a finished output into the two-tier store (local + TOS mirror) SERVER-SIDE, the
// moment we first see it — byte durability must never depend on the browser tab staying
// alive to run a client-side effect. Best-effort: a store hiccup never fails the poll.
const checkInUrl = async (url) => {
  if (!url) return null;
  try { return (await storeCheckInUrl(url)).url; } catch { return null; }
};

// Several loops ask after the same render, and each one that sees it succeeded would download and
// mirror it again. A task's output lands once here: callers that arrive while it is being stored
// await that one landing, and callers after it get the stored answer with no call to Ark and no
// download. Only a landing whose video reached the store is kept, so one that could not be stored
// is tried again by the next caller.
const LANDED_KEEP = 300; // tasks
const LANDED_KEEP_MS = 30 * 60 * 1000; // well inside the life of the URLs Ark signs
const landings = globalThis.seedanceLandings || (globalThis.seedanceLandings = createLandOnce({
  max: LANDED_KEEP,
  keepMs: LANDED_KEEP_MS,
  whole: (r) => !!r.video_cache_url && (!r.last_frame_url || !!r.last_frame_cache_url),
}));

async function seedanceStatusHandler(req, res) {
    if (req.method !== 'GET') {
      res.setHeader('Allow', ['GET']);
      return res.status(405).end(`Method ${req.method} Not Allowed`);
    }
  
    const { taskId } = req.query;
  
    if (!taskId) {
        return res.status(400).json({ error: 'Missing taskId' });
    }

    // The key comes from .env.local only — never from the request, so a key the browser
    // still has stored cannot make every status poll fail with 401.
    let bearerToken;
    try { bearerToken = await arkKey(); } catch (e) { return res.status(500).json({ error: e.message }); }
    if (!bearerToken) {
      return res.status(500).json({ error: ARK_KEY_MISSING });
    }
  
    // A task's status is under the video endpoint: .../contents/generations/tasks/{taskId}. The
    // server's key goes to the server's own endpoint only: the base URL is never the caller's to name.
    let statusEndpoint;
    try {
      statusEndpoint = `${getEndpointUrl('video')}/${encodeURIComponent(String(taskId))}`;
    } catch (e) {
      return res.status(500).json({ error: e.message });
    }
  
    const landed = landings.peek(String(taskId));
    if (landed) return res.status(200).json(landed);

    try {
      const response = await fetch(statusEndpoint, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${bearerToken}`,
          'Content-Type': 'application/json',
        },
      });
  
      const data = await response.json();
      if (!response.ok) {
        return res.status(response.status).json({ error: 'Status check failed', details: data });
      }

      // Transform response to simplified format
      // API returns: { id, status: "succeeded", content: { video_url: "..." }, ... }
      const result = {
          id: data.id,
          status: data.status,
      };
      if (data.error) {
          result.error = data.error;
      }

      if (data.status === 'succeeded' && data.content) {
          // SOURCE-SIDE durability: the take (and its continuity frame) go into the
          // local store + TOS mirror before the client even learns they exist. The
          // one-time download cost rides the first succeeded poll of the task.
          return res.status(200).json(await landings.run(String(taskId), async () => {
              // The PNG last frame, returned because the task was created with
              // return_last_frame:true — used for shot-to-shot continuity. Field name is
              // tolerant; log the content keys once if none match so it can be corrected live.
              const last_frame_url = data.content.last_frame_url
                  || data.content.last_frame_image_url
                  || data.content.last_frame
                  || null;
              if (!last_frame_url) {
                  console.warn('[seedance-status] return_last_frame on but no last-frame field — content keys:', Object.keys(data.content));
              }
              const [video_cache_url, last_frame_cache_url] = await Promise.all([checkInUrl(data.content.video_url), checkInUrl(last_frame_url)]);
              return { ...result, video_url: data.content.video_url, last_frame_url, video_cache_url, last_frame_cache_url };
          }));
      }

      return res.status(200).json(result);
    } catch (error) {
      return res.status(500).json({ error: 'Request failed', details: error.message });
    }
  }
  
  export default seedanceStatusHandler;

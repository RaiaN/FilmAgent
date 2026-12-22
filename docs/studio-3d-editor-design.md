# Studio 3D: an editable set for animated films

**Technical design for implementation · Proposed · Desktop MVP**

Studio 3D turns a brief and visual references into a Blender set that an artist can stage, light, animate, and revise before rendering. The product is a **custom editor in the existing Electron Studio**, with native Blender available for specialist work. Both interfaces and the film agent operate on the **same live Blender scene**. A director can start in Studio, an animator can refine a curve in Blender, and the director can resume without exporting or rebuilding anything.

The first release succeeds if an artist can say “stop the train eight frames earlier; leave the camera alone,” preview the change, adjust the braking curve by hand, and reopen the saved shot with both edits intact.

## 1. What ships

| Surface | Artist can do in the custom editor | Native data affected |
|---|---|---|
| Viewport and outliner | Orbit, pan, zoom, look through either shot camera, select by click or name, hide for inspection, move/rotate/scale with local or world gizmos | Object transforms and parenting. Editor view and temporary isolation are session state; changing the film camera is explicit. |
| Set and look | Build a proxy from the brief, replace a proxy’s mesh with an approved asset, adjust material color/roughness/texture, place lights and change exposure-independent light power | Meshes, material slots, shader node inputs, images and light data. Shared users are shown before an edit. |
| Camera and shots | Set the active shot camera, lens, frame range and composition; compare camera A and B on the same set | Camera object and camera data, plus shot-to-camera binding. Navigating the editor never keys the film camera. |
| Animation | Scrub, play, insert/move/delete supported keys, edit interpolation and Bézier handles, compare before/after | Native Action, slot and F-curves. No sampled replacement when editing an authored curve. |
| Agent review | Read a note, see affected objects/channels and frame ranges, inspect a preview, apply or discard | A proposed edit has no authority over the working scene until accepted. |
| Handoff | Open the **same running session** in Blender for mesh editing, rigs, node graphs or complex animation; return to Studio | Native edits survive even when Studio has no custom control for them. Unsupported features show as native-only rather than being flattened. |

MVP is one local artist, one editable scene session, multiple cameras, proxy sets and simple textured sets. It does not promise production topology from one painting, a complete Blender UI clone, browser-only authoring, simultaneous remote artists, or a two-way conversion from generated video back to geometry. Character simulation and rig authoring stay in Blender for this release.

## 2. The scene is the contract

| Data | Authority | Persistence |
|---|---|---|
| Objects, geometry, parenting, lights, cameras, materials, animation, scene FPS and color settings | The owning interactive Blender process | Working `.blend`; immutable `.blend` snapshots on publication |
| Story, scene/shot IDs, selected take, review decision, reference versions | Existing `project.studio` model | Existing Studio project persistence, with a versioned 3D artifact reference |
| Texture and asset bytes | Project asset store | Relative paths and content hashes in snapshot manifest; bundle dependencies on publish |
| Viewport mesh buffers, selection, orbit, playhead display, property cache | Disposable editor projection | Rebuilt on attach; never sufficient to reconstruct a `.blend` |
| Brief, build recipe, agent proposals and receipts | Project history | Review and provenance records; **never replay the initial recipe over a hand-edited scene** |

The working file is editable by design. The live scene may contain unsaved native edits; never start a second writable Blender process from the last file save to answer a query. Preview and render workers may open isolated copies. A reopened shot binds to its exact set revision: publishing a revised set does not silently change an approved cut.

## 3. Architecture and viewport decision

```text
Studio renderer (React/Electron)
  viewport + outliner + inspector + curves + director review
       | scoped preload calls: inspect / gesture / propose / approve / publish
Electron main: local session broker, session ownership, jobs, journal
       | authenticated local IPC, bounded messages, sequence numbers
Blender bridge in the owning interactive process  <---- native Blender UI
       | main-thread reads / writes                      |
       +------------------ native scene -----------------+
                 |                         |
         evaluated geometry + deltas    immutable snapshot + asset manifest
                 |                         |
         custom preview viewport        preview / render worker → Studio take
```

**Decision:** build the custom viewport with a desktop WebGL renderer (proposed: Three.js) and a read-only projection of Blender’s evaluated geometry. Render navigation and drag feedback locally. At drag end send one edit to Blender; replace the provisional transform with the evaluated result. Blender supplies evaluated meshes, object matrices, camera parameters and material previews. Cache binary vertex/index buffers by content hash; instance shared meshes rather than transferring one per object. Send property/transform deltas separately. Curves and inspector values come from the bridge, not from a glTF animation export.

This delivers direct manipulation in a custom window without embedding a Blender OS window. It deliberately trades pixel parity for responsiveness: proxy shading, complex nodes, deformations and color transforms may differ. Label the viewport **Layout preview**. Provide **Blender preview** for selected frames or a playblast before approval. Never judge final lighting from the WebGL approximation. If mesh transfer misses its performance gate, release native Blender interaction plus Studio review as a limited pilot; do not market a frame viewer as the custom editor.

**Process boundary:** Electron main launches or reconnects to an owned, visible Blender session. A bundled, versioned Python bridge consumes bounded IPC work on Blender’s main thread via a nonblocking timer; large transfers and model/network calls stay outside Blender’s Python threads. Native and remote mutations must never interleave within a single operation. Defer remote writes during modal transforms, playback and unsupported edit modes. If reliable modal detection fails in the spike, use explicit **Edit in Blender / Return control to Studio** ownership rather than accepting simultaneous writes. Renderer code gets neither filesystem paths of its choosing nor arbitrary Python execution.

## 4. Identity, frames and shared data

- Assign persistent UUID custom properties to editable local Blender ID data-blocks (object, mesh, material, light/camera data, action). Names are labels. Scope IDs to scene document and session; validate uniqueness before mutation. Native duplication may copy custom properties: reconcile against the live identity map, remint the new copy, and invalidate ambiguous proposals. If ownership cannot be established after reload, stop and repair rather than selecting by name.
- Address a curve by **owner UUID + action UUID + slot binding + layer/strip + data path + array index**. Scope key edits by curve, previous frame and curve fingerprint. A key is not “the third key.” A rename, driver, NLA remap, constraint, or unsupported path can make direct editing unsafe; show why and offer native editing. In v1 write only supported local, singly bound actions on the simple timing path. List other actions/channels read-only.
- Define authoring units once: metres; right-handed, Z up in Blender; frames in scene time with rational FPS. Map metres and compass headings from the existing layout importer, convert camera local −Z forward/+Y up explicitly, and centralize the display renderer’s axis conversion. A 48-frame range from frame 1 ends at 48 inclusive. Frames and key handle coordinates retain subframe precision where present.
- Shared material/light/mesh data: inspector shows all users. “Change this bench only” copies shared data and rebinds that object in the same transaction. “Change all benches using this material” names all affected users in the review. Linked library data is read-only in MVP; localize or replace explicitly. Preserve the object UUID, parenting and action when replacing only its proxy mesh.
- Production file structure: collections for set, props, lights, cameras and references; one stable scene document per set/sequence in MVP. Shots bind cameras and frame ranges within that document. Scope separate performances with separate actions or an explicitly forked scene version; never infer shot-local edits from object names.

## 5. Command and review protocol

The UI and agent share a small operation library. Model output is an **intent**, never executable code. The bridge resolves targets and validates operations against live state. Agent planning, asset selection and camera suggestions may run independently; only the owner commits changes. No need for a separate agent to arbitrate a numeric edit.

| Command family | MVP operations |
|---|---|
| Inspect | Get hierarchy, evaluated transform, material users, shot camera, supported curves and selected frame; resolve a selection to IDs |
| Set dressing | Create from trusted primitive/asset recipe, parent, replace mesh, transform, bind material, set a supported shader socket |
| Cinematography | Create light/camera, set lens or power, bind camera to shot, set frame range |
| Motion | Insert/move/remove a key, edit handles/interpolation, retime specified keys on one channel; reject collisions by default |
| Review and output | Prepare proposal, preview on copy, approve, discard, checkpoint, publish, render approved revision, cancel job |

Example of a **resolved** proposal (identifiers abbreviated). A note may produce several operations, but it has one approval and one commit:

```json
{
  "proposalId": "p17",
  "documentId": "station",
  "baseRevision": 41,
  "reads": [{"target": "train.location.y", "fingerprint": "curve-h41"}],
  "writes": [{"object": "obj-train", "action": "act-arrival", "slot": "train",
              "layer": 0, "strip": 0, "path": "location", "index": 1}],
  "ops": [{"kind": "moveKey", "targetIndex": 0, "fromFrame": 48,
           "toFrame": 40, "handles": "preserveRelativeOffsets"}],
  "reason": "The arrival ends eight frames earlier. Camera keys are outside the write set."
}
```

The illustrative read label resolves to the same full channel identity as the write. In production, fingerprint full channel content (keys, interpolation, handles, modifiers and binding), plus any dependencies used to choose the edit. If train arrival is driven by a path constraint, moving a Y key is wrong: inspect the effective controller and propose the supported operation or hand off. For automatic handles, let Blender recompute and report the evaluated curve; for manually positioned handles, preserve offsets unless the artist asks otherwise.

**Review lifecycle:** `proposed → preview ready → applied | rejected | stale | failed`. Preview takes a snapshot **including unsaved changes** and applies candidate operations only to its copy. Show the before/after playblast, affected channels, why they change, and any inferred geometry. Approval binds to a digest of the exact operations and inputs. Artist gestures are already explicit user actions and do not require an approval dialog per drag. Final render is a separate user action.

**Conflict and recovery rules:**

1. At attach, reconcile IDs and build a projection. Native depsgraph/undo/redo/load events invalidate dirty projections; coalesce updates and emit numbered deltas. A sequence gap causes a full resync. Notifications are hints: re-read affected native data before committing.
2. Serialize writes. Validate the entire proposal including locks, asset availability and fingerprints inside the main-thread command. Reject on any touched dependency change. An unrelated camera edit can survive an approved train-only change if its independence is verified; MVP may conservatively mark any intervening revision stale. Never silently regenerate or overwrite a stale proposal.
3. Before an agent batch, persist a recoverable snapshot of current native state and a pending journal entry. Apply validated ops as one native undoable operator; publish a new revision only after the whole operation succeeds and the durable checkpoint exists. On failure restore pre-state before releasing write ownership. Disk exhaustion fails closed before writing. Native undo of a committed edit is a **new observed change**, not a rewrite of history.
4. Use command IDs for idempotency. Journal the command ID and resulting revision with the checkpoint manifest, then atomically replace the current manifest pointer. On restart resolve pending records against that pointer, reattach/resync, and show any recoverable unpublished native work. Never retry a mutation solely because its acknowledgment was lost. Save-as/fork gets a new document ID; opening an unrelated file detaches the session.

## 6. From references to an editable set

1. **Brief and references.** Attach approved plates, location art and optional floor plan to the Studio scene. Preserve source asset IDs, versions and intended uses (layout, palette, object identity). Ask for scale only if the scene cannot be blocked meaningfully; otherwise mark estimates.
2. **Blockout proposal.** Infer dimensions, floor, navigable space, camera positions, main props, likely occluders and unknown reverse angles. Reuse existing layout plans where available. Use trusted procedural builders for architecture and separate movable assets. The artist can compare the concept with two actual camera views before approving the blockout.
3. **Set dressing.** Resolve approved assets or create simple procedural meshes/materials. Record substitutions and unseen/inferred geometry. A painted facade is acceptable as a labeled background card; a door the director wants opened needs a separate leaf, pivot and controllable rotation. A texture cannot supply that mechanism.
4. **Animation.** Translate approved beats into shot frames and key the relevant transforms or simple controls. Keep independent camera and object actions. Expose what was actually keyed. An animator can refine those keys in either interface.
5. **Review and handoff.** Save a picked blocking version with an artifact ID, `.blend` hash, asset manifest, cameras, frame ranges and preview. Render from that immutable revision. A downstream Seedance take may use a playblast or stills as conditioning; the take is derived media and cannot replace editable scene state.

## 7. Fit with ModelArkStarterKit

| Existing code | Proposed integration |
|---|---|
| `utils/film/scene/format.js`, `build.js`, `geometry.js` | One-way **Promote layout to Studio 3D** importer. Preserve source element IDs as provenance, map metre scale, compass direction and lens, test framing. The current layout’s 5–30 s constraint does not constrain native shot lengths. |
| `utils/film/scene/render.js`, `pages/api/film/scene-frames.js`, `utils/film/core/previz.js` | Keep existing SVG/image-based previz operational. Once promoted, generate the 3D shot’s reference frames from its Blender revision. No bidirectional mirroring to the plan or schematic. |
| `utils/film/studio/model.js`, `components/studio/` | Extend blocking versions with optional `sceneArtifact` and shots with `cameraBinding`. Use existing review/picked semantics for film selection. Reopening a working session is distinct from publishing/picking a revision. Preserve older projects without migration on read. |
| `electron/main.js`, `electron/preload.js` | Add an allowlisted `scene3d` bridge, enforce trusted renderer/session ownership, manage Blender processes and job cancellation. Keep context isolation; plain browser mode offers published previews and no local authoring controls. |
| New `components/studio/scene3d/`, `electron/scene3d/`, `tools/blender_bridge/`, `tests/scene3d/` | Separate projection/editor, broker/storage, native adapter and contract/round-trip tests. Package bridge resources outside ASAR via explicit build configuration; use an installed, user-selected Blender binary for the pilot. |

Use one machine-local working directory per document and immutable revisions under the chosen project asset root. Store artifact IDs in Studio, never a developer’s absolute path. Manifest includes Blender/bridge version, scene hash, dependency hashes, frame range, FPS, camera UUID, resolution, color settings and output checksums. Missing textures produce an actionable path list and block final publication. If publishing the Studio version fails after snapshot creation, retry the reference update by artifact ID; never regenerate the scene. Pilot assumes local disk; shared filesystem locking and cross-machine synchronization require a later design.

## 8. Implementation sequence and release gates

| Gate | Build | Evidence required before proceeding |
|---|---|---|
| A · Ownership spike | Launch local Blender; attach inspector; one camera and animated prop; test native edits, undo and reload | Same UUID after rename/save/reopen. Retime prop in Studio, edit camera handles natively, recover both. Reject conflicting edits to the same curve. Prove exclusive ownership during native modal work or ship explicit handoff. |
| B · Custom editor | Outliner, pick buffer, transforms, camera view, inspector, basic timeline/curves, binary mesh cache | Pick and move instanced props independently. Verify local/world transforms with a rotated parent. Compare projection against Blender at matching aspect, lens and sensor fit. Native-only node graphs and rigs survive no-op open/save. |
| C · Brief to set | Reference intake, procedural blockout, approved assets, review and immutable snapshots | Complete the station brief with two useful angles, a separately editable train/door, a textured material and a controllable light. Artist signs off the inferred reverse angle. |
| D · Agent revision | Scoped proposals, copy previews, locks, transaction journal, conflict recovery, revision selection | Reject leaves live scene unchanged. Approval changes only declared authored channels. Simulate crash before/after publish, lost acknowledgment, stale target and missing texture. Recover without duplicate edits or lost pre-proposal work. |
| E · Film handoff | Playblast, publish picked blocking, local final render from snapshot, attach take | Reopen an approved take from a fresh project directory with all assets; check camera, frame count, color settings and render source hash. Artist can keep editing the working scene while the approved revision renders. |

**Pilot measurement targets (proposed, not benchmarks):** record hardware, mesh size, materials and instance count. On a 1,000-object/1M-triangle proxy station at 1080p, target ≥30 fps during orbit, p95 ≤100 ms from drag release to confirmed transform on local IPC, and ≤2 s for native changes to appear when idle. Measure cold attach, memory and snapshot/preview latency separately. Exclude rendering time from edit acknowledgment. Profile a real textured set before committing to hero-asset budgets.

**Film acceptance test:** an artist who did not author the scene must be able to move the bench one metre, cut to a reverse angle, change one material without changing its sibling, soften a light, and stop the train eight frames earlier while preserving the camera’s hand-edited handles. Compare untouched native channel values and dependencies, not just screenshots. Then save, close, reopen in stock Blender without the Studio bridge, scrub and render. The file and authored controls must remain useful on their own.

**Baseline actually checked:** the local installation reports Blender **5.2.0 LTS**. A headless smoke test created separate camera/train actions, moved the train’s final key from frame 48 to 40, renamed the train, saved and reopened a `.blend`, then verified its persistent ID and the camera’s unchanged key coordinates, handles and interpolation. This validates the basic native representation only. IPC, custom viewport, conflict detection, atomic recovery, packaging and performance are proposed work. Start with Gate A; the first consequential unknown is safe coordination with a real artist editing in the foreground.

Technical references: [Blender Python threading constraints](https://docs.blender.org/api/current/info_gotchas_threading.html), [application timers](https://docs.blender.org/api/current/bpy.app.timers.html), [actions and slots](https://docs.blender.org/manual/en/latest/animation/actions.html), [FCurve API](https://docs.blender.org/api/current/bpy.types.FCurve.html). Pin bridge compatibility to tested Blender builds; do not infer compatibility with a new release from the documentation alone.

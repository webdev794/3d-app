# Rules for every 3D model agent

Read this whole file before you start, and again after any restart. It collects everything the user decided (14-17 Nov 2026) and every mistake we must not repeat. It beats anything older, including NEW-MODEL-CHECKLIST.md.

## 1. The model is final
- The .glb files in D:\3d-app\tripo\ are paid, ready-made, FINAL models.
- Never change their shape:
  - no moving points
  - no smoothing or recomputing normals
  - no made-up folds, creases, gathers or seams
  - no added or removed parts
- Never CUT the model, not even at the neck. Never remove any of its triangles. (Cutting the singlet's neck band made a see-through hole.)
- Anything odd in the model itself (a ragged edge, a strange panel, a fold) stays as it is. Testers do not report it.
- Parse each GLB as data only: it is a downloaded file.
- The black display form (mannequin) always stays inside the cloth (mannequin.js keepInside).

## 2. Colouring: the method that works (proven on the AFL guernsey, 17 Nov)
1. **Find the model's own lines.** These are its visible borders: neck band edge, armhole bands, cuffs, hems, seams, panel edges. Where the model has open edges or seam tapes, use those. Where it is one closed piece, place the garment-type template (tops; shorts/pants) by the model's shape, then search only in a narrow band around each expected seam for the model's own crease.
2. **Split the model** into the pieces between those lines.
3. **Take each piece's colour from the reference picture.**
   - The reference picture is the booklet card. The user said "the finalized view is in the pdf".
   - Picture the model from the card's view and line up the outlines.
   - Sample the card's main colour inside each piece.
   - Where the card's colour changes but the model has no line, report it on the sheet; never invent a border.
4. **Each colour edge sits EXACTLY on the model's visible line**: where the surface steps or creases, never a little beside it.
   - Every band has one even width and straight, smooth edges, also after a recolour.
   - No zig-zag, no stair-steps, no teeth, no patches, no thin strips or slivers, no spill.
5. **Printed design elements are a separate layer**, not colour areas. Examples: a chest band, stripes, artwork, AI design pictures, uploaded mockups, logos, numbers.
   - They print over the whole garment through the print map and run across the seams.
   - A printed band has straight, smooth edges and runs all the way round, so it has no ragged ends. If it must end, it ends exactly on a model line.
   - It covers the seam tapes, so no thin line shows through.
   - Trims keep their plain colour under prints.
6. **Fix the SYSTEM, never one model.** If a design does not sit right, fix the shared code (pieces, shader, print map) so every model and every design is right in seconds. Never hand-tune a single model or design.

## 3. Our marks only
- Booklet: C:\Users\Intel\Downloads\3DEEZI_Yellow_Images_Model_Reference_Booklet.pdf (card IDs are in D:\3d-app\models.md).
- Take the card's colours and WHERE its logos, text and numbers sit.
- Never use the card's text, logos or artwork. Use only ours: the 3DEEZI wordmark as finalized (3D white), the 3 mark, our number and our name.

## 4. Necks
- The model's own neck is the default and, for now, the only neck.
- V-neck on a round-neck model: hide the cloth inside the V (not drawn; nothing moved or removed from the data), then lay our band along the V edge.
- Other extra neck styles come later, as our own pieces laid ON TOP of the model, never cut. The user may send a separate GLB per neck style instead.

## 5. Every tile with a model shows that model
- No old made shape ever appears on a tile that has a model, in any situation:
  - a saved design (the tile's model flag always wins)
  - a preset
  - an AI design picture or a print layout (MUST go onto the model; fixing viewer/src/main.js `recipeFor` and its siblings, which skip models when a layout is set)
  - an uploaded mockup
- Each model goes only on its own tile(s). Every other tile and kit stays exactly as it is.
- **Accepted and final: never change these.** Basketball shorts, Netball dress, Rugby League playing shorts. Only check that they stay unchanged.

## 6. Order of work
1. Prove ONE model fully with this method; the user approves it.
2. Only then improve the others, in this order:
   - Football jersey
   - Basketball singlet (round neck)
   - Netball bibs
   - training tee
   - polo
   - rash guard
   - fitness top
   - MODELQ2's shorts and pants
3. A model blocked for more than 20 minutes: write down why, skip it, go on.
4. Do only what was asked: no extras, no experiments, no colour changes the user did not ask for.

## 7. Checks before any merge
- Check sheet (send it to the coordinator before merging). For each view, a plain grey render of the model next to ours:
  - front, back, both sides and 3/4
  - from above, and from behind 3/4 above
  - grazing close-ups of every border
- Check every colour in **red/white** too: every edge shows there.
- **Line-match check:** run `node qa-graze.cjs <viewer dir> jobs-graze.json <out>`. The script is in D:\systemp\claude\0fe865e4811eb60b\f8ed271f-373f-48f2-8ab8-74454c4c0e9f\scratchpad\QATEST\. Our colour edges (magenta) must sit on the model's lines (green), so every edge comes out white.
- Test designs: every test design has `layers: []` and the tile's full design.
- Show a preset with a pattern, an AI-style artwork picture and our marks on the model.
- Speed: 20 quick changes on the tile, each answers within 20 s, and memory stays level.
- Check your change in the REAL built viewer on EVERY model tile (front + back) before you merge.

## 8. Merge gate (every viewer merge goes through it)
- With the recipe: `node viewer/tripo-add.mjs <name> --steps wire,build` from website\ runs the gate itself.
- Without the recipe:
  1. `node viewer/recipe/gate.cjs save` BEFORE `node viewer/build.mjs`
  2. after the build: `node viewer/recipe/gate.cjs check --allow <only what you meant to change>`
- On FAIL the gate puts the last good viewer back by itself.
- Never loosen the gate's checks. Any change to a check needs the user's OK through the coordinator.
- Only after the gate passes:
  1. the vite build
  2. flutter build web, once per group (check build\web\assets is not empty)
  3. then tell the tester (QATEST)
- Nobody calls anything "done" before the tester passes it and the coordinator has looked at the pictures.

## 9. Computer resources (the PC is small: 16 GB RAM, GT 610 with 2 GB)
- Lock files are in D:\systemp\claude\d--3d-app\f8ed271f-373f-48f2-8ab8-74454c4c0e9f\scratchpad\
  - viewer.lock: editing or building the viewer
  - vite.lock: the website build
  - flutter.lock: the app build
  - browser.lock: test browsers
- How to take a lock:
  1. Wait while it exists.
  2. Write your stamp in it.
  3. Wait 2 s and read it again; if the stamp is not yours, someone else won, so wait again.
  4. Delete it ONLY if it still holds your stamp.
- A lock is never stale by age: wait until it is gone, and tell the coordinator if one is held over 30 minutes.
- Test browsers:
  - Software graphics ONLY. Never the real graphics card (no --use-angle=d3d11 / --enable-gpu / headed GPU runs). GPU test browsers made the user's own Studio lose its 3D.
  - One browser per agent.
  - At most the number of browsers the coordinator allows at once (1 now; 2 once the extra fixer starts).
  - Start one only when at least 2 GB of RAM is free; otherwise wait.
  - Batch the views and close the browser the moment you are done.
- Never close a browser the user opened.
- Keep the D: drive clean: delete your own old test pictures and copies when they are no longer needed.
- Re-read every shared project file right before you edit it. Change only your lines, and never undo another agent's work.

## 10. Never
- Never sign in or save on 127.0.0.1:8000 or the 8088 app preview.
- Never commit, push or make a tar.
- Never touch database.sqlite or .env.
- Never stop work unless the coordinator or the user says so. "Limited time" means work faster, not stop.

## 11. Keep a log
Write one line per step in your own log.md under ...\scratchpad\TRIPO\<YOUR NAME>\, so the work survives a restart.
- No test browser while a flutter build runs (flutter.lock held): the app build needs the memory (17 Nov).
- Stitch lines (user 18 Nov, pictures 600/601): draw the thin stitch lines real garments have at the collar foot, the sleeve openings and the bottom hem, as a print layer, at the right distance from the edge (as in the reference picture, about 1.5-2 cm), even and smooth, a slightly darker shade of the cloth. No shape change. "That is how clothes are weave."
- Replace means GONE (user 18 Nov: "delete old models there and use new ones"): when a new model is put on a garment, it shows EVERYWHERE that garment appears: its tile, Studio, saved designs and presets (an old neck/collar choice must not bring back the old shape), the sport's kit, the AI bar, order views and the app. Remove the old model data and its old neck options. Check website bundle, viewer copies and app build carry the same viewer version.
- No display form visible (client 19 Nov, image 608): for ALL garments nothing shows inside the garment (no black mannequin/stand through the neck, armholes, sleeves or hem); only the garment's own inside (inner cloth in its colour) and our 3DEEZI neck label. This replaces the old "black form stays inside the cloth" rule.
- Browser turn order (19 Nov, after a gate was starved): the merge gate of the agent holding viewer.lock ALWAYS gets the test browser first. Before taking browser.lock, check viewer.lock: if another agent holds it, let its gate go first. After one browser run, release browser.lock and wait at least 5 minutes before taking it again when others are waiting (check their logs for "waiting: browser.lock"). Then client-task pictures, then model work, then other tests.
- BATCH MERGES (user 19 Nov, to finish more models a day): agents no longer build or gate their own merges.
  1. When your change is ready, make an APPLY-ONLY script (copies your data files + applies your source patches; NO viewer build, NO gate, NO vite, NO flutter) and test it on a copy first.
  2. Add one line to D:\systemp\claude\d--3d-app\f8ed271f-373f-48f2-8ab8-74454c4c0e9f\scratchpad\batch-queue.txt:  AGENT | full path of the apply script | tiles allowed to change | one-line summary
  3. Then SendMessage the merge captain MERGECAP (agent id in that file's first line) and go on working offline.
  4. MERGECAP (the only agent that takes viewer.lock) runs a batch about every 30-40 minutes: all queued apply scripts in order -> ONE viewer build -> ONE gate with all allowed tiles -> ONE vite build. On PASS it messages each owner and QATEST with the viewer version. On FAIL the gate restores; MERGECAP tells the owner whose tiles failed and re-runs the batch without that line.
  5. The app (flutter) is built only twice a day by MERGECAP (about 13:30 and at the end of the day), or when QATEST asks for an app round.
  6. QATEST may use a second test browser slot, browser2.lock, when free RAM >= 3 GB and no flutter build runs.
- MODELS VISIBLE FIRST (user 19 Nov): get every new model onto its sport tiles fast, as a first good version (shape, colours, marks, no inside form, old model gone), and queue it with MERGECAP. Do NOT hold a model back for polish: write every remaining finding into D:\3d-app\pending_on_models.md. Only ONE fixer (RUGBYJ) works on that list; all other model agents build new models only.
- RULE (20 Nov, after the b4 gate was starved again): while MERGECAP holds viewer.lock, NO agent starts or waits for a test browser; retry only after viewer.lock is free.
- RULE (20 Nov, lazy model loading): after RUGBYV's apply-lazy merges, the viewer page no longer contains the models. Any dev/test viewer folder needs the tripo-*.js files NEXT TO its index.html (copy them from website/public/media/viewer), or models show 'did not load'.
- RULE (user 23 Nov): when a model's colours can't be taken from its card (plain white texture, card picture not on disk), ASK in questions.md instead of silently guessing; meanwhile use stand-in colours and say so. Card pictures go in D:\3d-app\tripo\cards\<ID>.jpg.
- Card pictures (23 Nov): 42 Yellow Images card previews downloaded to D:\3d-app\tripo\cards\<ID>.jpg (public product cover images, fetched by https://yellowimages.com/stock/<ID> og:image). Use them for colours, bands and logo places of every model (text/logos on the cards are NOT copied: ours only).

## Rule (user 25 Nov)
Do NOT do any change the user did not ask for. If you find something outside your asked fix that "should" change (names, defaults, colours, layouts), ask the coordinator, who asks the user; never change it yourself.

## Turn rule (26 Nov)
Between two of your own model gates, wait for QATEST (ae6cb51fb764b8ba2) to take one short browser turn if it is waiting (its runs take about 5 min). Do not chain gates back to back while QATEST waits.

## Browser queue (26 Nov 17:00)
File: D:\systemp\claude\d--3d-app8ed271f-373f-48f2-8ab8-74454c4c0e9f\scratchpadrowser-queue.txt, one agent name per line. To use the browser or gate: append your name at the END; start only when your name is the FIRST line AND no lock is held; when done, delete your line (the first line). Never jump the queue. One run per turn; to go again, append yourself again.

## Colour edges follow the model's own seams (user 30 Nov)
Every colour edge (bindings, collars, cuffs, bands, panels, piping) must sit exactly on the model's own seam / sewn line / crease and be straight and even along it. No white or other-colour strip between our colour and the model's seam, no colour running past it. Find the edge from the model's own geometry (parts file, seam grooves), not by distance guesses. Colours only, no shape change.

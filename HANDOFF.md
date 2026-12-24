# HANDOFF

Source of truth for progress. Last updated 2026-12-24, after dataset rendering and before any model was trained.
Anything not confirmed by a test or a run is marked **UNVERIFIED**.

## 1. Goal and scope

Feasibility prototype for a Technion project (error detection on a Tecan Freedom EVO 75 with a digital twin).
The user asked for all of this, run autonomously, without asking permission, until "tested, verified, complete, done, impressive, final":

1. A realistic digital twin of the EVO 75, viewable in the browser, modelled on the supplied demo video and documents.
2. Several confirmed working protocols: liquid really moves between vials; levels change in source, pipette and destination; colours mix by the amounts mixed; collisions between the arm and any object are detected and flagged; used tips go down the waste chute.
3. Automatic synthetic labelled training data. Bounding boxes for all objects come from known scene geometry, not from pixels.
4. A vision model (YOLO fine-tune or similar) trained on simulated data only that detects objects, then the error types: operator errors, evaporation of ethanol, a tip falling off while the robot claims success, and so on.
5. Everything (project, results, demos, simulations) in a web-accessible form that is easy to view and share.
6. A checklist of all tasks. Test every iteration; move on only when that feature's tests pass.

Supplied inputs (session uploads, NOT in the repo): `/root/.claude/uploads/1d1c6f70-3e28-5f18-bb8c-1e049cff268d/` holds
`76110c6c-daniel_ishai_aharonovitz_209723642_submission2.docx`, `e8753f44-demo_video.mp4` (Isaac Sim, 1280x720, 50.7 s), `2f8d8d43-AI-Driven_Digital_Twin_Framework_1.docx` (two renders inside).

What the documents ask for and we follow: traceability matrix (requirement, vessel, property, checkpoint, evidence); decisions are match / discrepancy / inconclusive; R1 correct liquid colours before transfer and of the mixture; R2 fill after an ethanol hold; train, select and set thresholds on synthetic data only, then freeze; pilot bar 18/20 faults caught and 18/20 clean runs cleared, within 5 s, exact 95% binomial intervals; unseen colour combinations; compare fixed and randomised rendering; advisory mode; an EVOware interpreter is a stated next step.

## 2. Architecture and key files

One deterministic JavaScript core runs in the page, Node tests, dataset renderer and evaluation. `web/` is a static site with no build step.

| File | Purpose |
| --- | --- |
| `web/js/core/sim.js` | `Sim`: blind controller (`belief`) driving the physical `world`; motion, collisions, aspirate/dispense, tip loss, waits, checkpoints, events |
| `web/js/core/world.js` | Physical truth: labware, vessels, spills, loose tips, foreign objects, evaporation bookkeeping |
| `web/js/core/layout.js` | Worktable layout, robot limits/speeds, `surfaceUnder()` collision height function |
| `web/js/core/vessels.js` | Vessel and tip shapes; exact volume to height conversion |
| `web/js/core/liquids.js` | Components, Beer-Lambert colour, Margules evaporation, CIELAB distance |
| `web/js/core/physics.js` | Rapier rigid bodies for loose and ejected tips |
| `web/js/core/protocols.js` | Five protocols: mix, dilution, liposome, matrix, worklist |
| `web/js/core/gwl.js` | Tecan `.gwl` worklist parser |
| `web/js/core/faults.js` | Requirements R1 to R6, fault catalogue, page presets |
| `web/js/core/geometry.js` | 14 classes, object primitives, cameras, `labelScene()` geometry labels with ray-cast visibility |
| `web/js/core/rng.js` | Seeded generator |
| `web/js/render/scene.js` | three.js view of a Sim |
| `web/js/render/randomize.js` | Domain randomisation of state, look, camera; sensor model |
| `web/js/render/headless.js`, `web/render.html` | Page driven by the tools (`window.example`, `window.trial`, `window.record`) |
| `web/js/render/record.js` | Demo-video frame composer |
| `web/js/vision/worker.js`, `decode.js`, `client.js` | ONNX Runtime Web in a worker, YOLO decoding/NMS, image preparation |
| `web/js/vision/monitor.js` | Verifier rules; sees images, spec and controller ledger only |
| `web/js/vision/evaluate.js` | Randomised closed-loop trials, seven failure modes |
| `web/index.html`, `web/css/site.css`, `web/js/ui/app.js`, `web/js/ui/pages.js` | The page. `pages.js` needs `web/data/results.json` |
| `web/vendor/` | three, Rapier, ONNX Runtime Web, OrbitControls, RoomEnvironment, RoundedBoxGeometry |
| `tools/serve.mjs`, `tools/browser.mjs` | Static server; headless Chromium opener |
| `tools/make_dataset.mjs` | Dataset renderer |
| `tools/train_detector.py`, `train_detector_names.py`, `eval_detector.py` | YOLO11n fine-tune, class names, per-class AP |
| `tools/train_state.py` | Fill and colour network |
| `tools/eval_runs.mjs` | Runs closed-loop trials in parallel |
| `tools/record_demos.mjs` | Renders eight demo videos |
| `tools/isaac_annotations.py`, `tools/test_isaac.py` | Hand labels of 9 Isaac video frames; zero-shot recall test |
| `tests/*.test.mjs` | `core`, `protocols`, `faults`, `labels`, `vision` |

## 3. Decisions, reasons, rejected alternatives

- **Browser twin in three.js, not Isaac Sim.** Must be viewable in a browser; no GPU here. Isaac Sim stays the project's own engine; layout follows its renders. Blender was not pursued (a second scene to maintain).
- **Controller belief separate from world truth.** Failures then emerge physically (evaporation leaves the tip above the surface, so it draws air while the log says OK).
- **Absorbance mixing, not RGB averaging**, so blue + yellow is green and evaporation darkens the mixture.
- **Collision by height function under a vertical tool**, not mesh collision: exact for this kinematics, fast, deterministic. Rapier is used only for free tips.
- **Labels from primitives + camera matrix + analytic rays.** An ID render exists only inside `tests/labels.test.mjs` as an independent check.
- **Six clear 12 mL glass vials added on the empty right side of the deck.** Not in the reference; needed so fill level is visible from the side.
- **Single channel**, as in the demo. Smoky translucent tips so liquid in them is visible.
- **YOLO11n (pretrained) + separate small state network.** Fill and colour need regression with uncertainty, not boxes. YOLO11n is AGPL-3.0; stated in README.
- **Same monitor code live and in evaluation**, so results describe what the user sees.
- **R5 caps**: only overhead and oblique views, each cap assigned to the nearest tube (see failures).
- **Held-out object `scissors`** never appears in training; tests unseen foreign objects.
- **Hosting**: a claude.ai artifact via `publish_files` (private until the user shares it), plus static `web/`. GitHub Pages was not enabled, since that would make it public without being asked.

## 4. What works and how it was verified

Latest full `npm test`: 62 of 62 pass with the final models (includes `networks` and `page`). Earlier breakdown:
- `tests/core` + `protocols` + `faults`: 34 pass. Volume conservation to 1e-6 relative, mixing ratios, 1:2 dilution series, chute count equals tips used, every vessel reachable without contact, all nine fault types, determinism, frame-rate insensitivity.
- `tests/labels`: 3 pass. 141 boxes, mean IoU 0.960 with the ID render, 97.9% within IoU 0.8 or 2 px.
- `tests/vision`: 14 pass. Rule layer with a perfect "oracle" detector: no flags on 4 nominal protocols, 8 fault types caught. This does NOT test the neural networks.
- Page seen in one 1200 px light-mode screenshot (tip_loss, no model). Live camera checks, dark mode, phone, `.gwl` box: **UNVERIFIED**.
- Dataset complete: `ds` train 3000 (15,585 crops), val 240 (1,258), test 300 (1,537), unseen 100; `dsf` (fixed look and camera) train 800 (4,457). Samples of a trial batch were viewed and looked right.
- Pretrained weights downloaded; torch, ultralytics, onnx installed.

## 5. In progress or broken

- **YOLO CPU speed (settled).** Idle machine, 480x640, batch 16, forward/backward only: 0.10 to 0.13 s/image float32, 0.058 to 0.074 with bf16 and channels_last. Earlier 2 s/image figures were taken while renderers used all cores.
- **Push works (fixed 2026-12-24).** It was refused with 403 until the user checked the Claude App's repository access and reconnected GitHub. `git push -u origin claude/relaxed-mccarthy-8bardb` now succeeds; the `push negotiation failed` warning is harmless. Push after every commit.
- **`web/data/results.json` does not exist**, so Runs, Results, Data and Method show an error text.
- `README.md` names `docs/CHECKLIST.md`, which does not exist yet.

## 6. Approaches that failed

- Coarse, fixed sampling of long thin parts gave wrong channel boxes (IoU 0.40). Now a ring about every 4 mm.
- Treating the conical-tube rack as a solid block hid the tubes' lower part. It is an open tray.
- Front view for cap checks: Falcon2's legitimate cap projects onto Falcon1's cap position, a false R5 on nominal liposome runs.
- `labelScene` on the whole deck for each tip check made the vision tests exceed 2 minutes; use its `only` filter (13 s now).
- Disposing materials before the next scene compiles forces shader recompilation (about 0.6 s per scene); `TwinView` frees old meshes one scene later.
- Precomputing the noise table did not speed rendering up; the cost is WebGL readback at 1280x960. About 3 to 4 images/s with 4 workers.
- Playwright `page.click` times out on the page under CPU load; call `element.click()` in `page.evaluate`.
- GitHub push works (section 5). Push only to the working branch, no other repository.

## 7. Constraints and conventions from the user and session

- Fully autonomous; do not stop to ask permission. Iterate until each feature's tests pass before moving on.
- Keep a checklist (section 11). Follow the supplied video and documents.
- After every completed subtask: run tests, update this file, commit. Commit only working states, on a separate branch. Branch: `claude/relaxed-mccarthy-8bardb`; push nowhere else. No pull request unless asked.
- Commit messages end with the `Co-Authored-By` and `Claude-Session` lines used in `git log`. No model identifier in the repository.
- Write simulation output to log files; read only errors and summary metrics into the chat.
- If blocked: record blocker and attempts here, then continue with the next independent step.
- Keep commands short: run independent slow parts in parallel, aim at about a minute per check unless reliability needs longer, do not skip checks, do not overload the machine. Ask before deleting things you did not create if they hold anything unexpected.
- Do not send the user's name, email or project to outside services. Use "they" for people whose pronouns are unknown.
- Say plainly what is not proven, above all that no real robot footage has been tested.
- Scratch files go in `/tmp/claude-0/s/327545889285/scratchpad` ("scratchpad" here), not the repo.

## 8. Commands

Install: `npm install`. Python: `python3 -m venv venv && venv/bin/pip install torch torchvision ultralytics onnx onnxruntime onnxslim`.
In this container the Python environment is `scratchpad/venv` (torch 2.16.0, ultralytics 8.4.255, onnx 1.24.0, onnxruntime 1.32.0).
Weights: `https://github.com/ultralytics/assets/releases/download/v8.3.0/yolo11n.pt`, saved as `scratchpad/weights/yolo11n.pt`.

- Page: `npm start`, then http://127.0.0.1:8080
- Tests: `npm test`. In parallel: `npm run test:core`, `node --test tests/vision.test.mjs`, `node --test tests/labels.test.mjs`
- Dataset: `node tools/make_dataset.mjs <out> <split> <count> <firstSeed> [--fixed] [--unseen] --workers 4`
- Isaac frames (640x480, padded): for index i and second T[i] in `tools/isaac_annotations.py`, `ffmpeg -ss T -i demo_video.mp4 -frames:v 1 -vf "scale=640:360,pad=640:480:0:60:color=0xa8a8a8" NN.jpg`. Already in `scratchpad/isaac/images`.

## 9. Simulation details

- **Simulator**: custom, in this repository. three 0.180.0 (rendering), @dimforge/rapier3d-compat 0.19.3 (free tips only), onnxruntime-web 1.23.2, Node 22.24, Playwright 1.63 Chromium with SwiftShader WebGL. Isaac Sim is not used here.
- **Robot model files**: none (no URDF, USD or CAD). The robot is procedural: numbers in `layout.js` (`DECK`, `ROBOT`, `CHUTE`, `STATICS`), vessels and tips in `vessels.js`, meshes in `scene.js`. Dimensions were estimated from the supplied renders and usual labware sizes, not measured on the instrument (**UNVERIFIED against hardware**).
- **Frame and units**: millimetres, right-handed. x left to right, y up with the deck surface at 0, z back to front. Deck x -35..565, z 0..372. Volumes uL, time s, angles rad about y, camera fov in vertical degrees. Rapier works in centimetres (factor 0.1). `pose.h` is the height of the channel's lower end; tip end = h - tip length. Bench at y = -250.
- **Timestep**: controller 1/60 s nominal (1/30 and 1/120 tested; recorder uses 1/50). Collision tested about every 1.5 mm of travel. Rapier 1/240 s, gravity -981 cm/s2, default solver iterations, CCD on for tips. A tip counts as resting after 0.25 s below 1.2 cm/s and 0.6 rad/s, or after 6 s.
- **Rapier materials**: tip density 0.5, restitution 0.3, friction 0.5, linear damping 0.1, angular damping 1.2; surroundings 0.25 and 0.55 (round vessels 0.2 and 0.4). Chosen for plausible settling, not measured.
- **Controller gains**: none. Motion is kinematic with trapezoidal profiles: 420 mm/s and 1500 mm/s2 lateral, 260 mm/s and 1600 mm/s2 vertical. Travel height of the tool end 162 mm, clearing the tallest item (capped tube, 124 mm). Speeds are plausible estimates.
- **Liquid handling**: 520 uL/s; aspirate 3 mm below the believed surface (6 mm when mixing), at least 0.8 mm above the floor; dispense 4 mm above the believed level. The 3 mm depth is why modest evaporation causes air aspiration.
- **Evaporation**: ethanol 0.50 and water 0.075 uL/mm2/h times activity (Margules A12 1.6022, A21 0.7947) times area times draft factor (nominal 1). Fault draft 9 to 16 makes a 2 h hold fall below 90% fill. Rates are order-of-magnitude values.
- **Collision policy**: `halt` or `blind`. Pick-up tolerance 2.5 mm.
- **Seeds**: runs are deterministic. Dataset first seeds: train 100000, val 500000, test 600000, unseen 700000, fixed ablation 100000. Planned: calibration trials 10000, final trials 20000. Python seed 0.
- **Known instabilities**: none seen in tests. A tip lost near the left edge can roll off the deck to the bench (y about -246), which is legitimate.
- **Reproduce the last good run**: `npm run test:core` (runs all five protocols and all faults headless).

## 10. Verifier thresholds

Frozen values and their basis: `web/models/thresholds.json` (set on calibration trials only). `DEFAULT_THRESHOLDS` in `monitor.js` are fallbacks, overridden by that file on the page.

## 11. Remaining steps, in order

Done:
- [x] Core simulation, five protocols, faults (34 tests)
- [x] Geometry labels verified by ID render
- [x] Rule layer verified with an oracle
- [x] Page, first version
- [x] Dataset rendered (all splits)
- [x] HANDOFF.md and CLAUDE.md

To do:
- [x] 1. (0.10 s per image at 480x640, 0.06 with bf16 and channels_last, on an idle machine; bf16 is on in `train_detector.py`) Read the uncontended YOLO speed result and fix the training budget. Done: image size, epochs and expected duration written here. Needs: nothing.
- [x] 2. Vessel-state network trained on `ds`, 24 epochs, 21 min; `web/models/state.onnx`, `reports/state.json`, `reports/state_breakdown.json`. Test (1,537 crops): fill MAE 3.32% (aim of 2% MISSED overall), median dE 5.9 (aim 6 met). Coloured liquid 1.50%; coloured vials from the side camera, which the verifier uses, 0.77% and dE 5.6. Colourless liquid 11.6%: hard to see, a real limit to report. Accuracy tracks stated uncertainty (stated sd < 2%: MAE 0.76%).
- [x] 3. Randomised versus fixed look, 4,457 crops each, same settings, tested on `ds` test: fill MAE 5.13% vs 6.25%, dE 7.72 vs 9.08 (`reports/state_rand.json`, `reports/state_fixed.json`). One seed each, so a modest indication, not proof.
- [x] 4. Detector trained: YOLO11n, 16 epochs on `ds`, about 2 h 05 min on 4 cores (load shared with other checks). Val mAP50 0.855, mAP50-95 0.716. `web/models/detector.onnx` is final and committed; `.pt` is in scratchpad `runs/main/weights/`.
- [x] 5. Test split (300 images), `reports/det_test.json`: mAP50 0.844, mAP50-95 0.706, precision 0.88, recall 0.82. WEAK: loose_tip AP50 0.18, spill 0.35; tip 0.80, channel 0.81, foreign_object 0.86; the rest 0.95 or more.
- [x] 6. Held-out scissors, 80 images (`make_dataset.mjs --kinds scissors`, seed 710000), `tools/eval_unseen.py`, `reports/scissors.json`: 46 of 50 noticed at conf 0.38, only 9 boxed at IoU 0.5 (it boxes the handles), AP50 0.09. Known kinds, test split: 143 of 176 noticed, 133 boxed well (`reports/known_objects.json`).
- [ ] 7. (running: 800 images each, 8 epochs, nice 19, scratchpad `runs_abl/{rand,fixed}`, results `abl_{rand,fixed}_test.json` and `abl_*_isaac/isaac.json`) Detector ablation, fixed versus randomised rendering. Done: both scored on `test` and Isaac frames and added to the results page. Drop and record if impractical.
- [x] 8. Isaac Sim frames, zero-shot, `reports/isaac.json`, `web/media/isaac/`: 109 of 128 annotated objects found (tip racks 26/27, tube racks 20/20, plates 21/21, conical tubes 10/24, caps 24/27, chutes 8/9). Images viewed: also some false boxes (loose_tip, duplicate troughs), not counted by the recall figure.
- [x] 9. Parity with final weights passes (fixtures regenerated).
- [x] 10. `tests/networks.test.mjs` passes, no longer skipped.
- [x] 11. Smoke test of `eval_runs.mjs` (seed 90000, epoch-1 detector): all seven modes ran, 7/7 faults flagged, 5/7 clean runs cleared (2 false foreign-object alarms), about 5 s per trial with 2 workers. Not a result, only a check of the code.
- [x] 12. Calibration: 140 trials (first seed 10000), then 140 more (first seed 30000) after a fix. `web/models/thresholds.json` holds the values and their basis; FROZEN, do not change after step 13. Fix found here: contents of a tube are now read only from a view where it is at least 55% visible (Falcon1 was read through the colourless Falcon2 in the front view, 3 false alarms). An earlier attempt, rejecting boxes that fit a neighbour better, did not help and was reverted. Second round: 70/70 faults flagged, 69/70 clean runs cleared (one fill misread by 0.33 mL).
- [x] 13. FINAL TRIALS, `reports/trials.json`, thresholds frozen beforehand: 140/140 faults flagged in time, 140/140 clean runs cleared, 20/20 on both arms in all seven modes. Exact 95% interval per arm 83 to 100%. Checkpoint time: median 3.3 s with 4 trials sharing the CPU (1 of 320 over 5 s, 5.1 s), 2.7 s alone (`reports/latency.json`).
- [x] 14. No misses or false alarms to examine. Thinnest margin: an attached tip scored 0.158 against a threshold of 0.15 (587 checks). Fault sizes are large (shift 9 to 15 mm, source at least 2 mL short); smaller faults are not scored and are listed as a limit.
- [x] 15. `tools/baselines.mjs`, `reports/baseline.json`: fixed colour rule 18/20 caught, 19/20 cleared; elapsed-time rule 0/20 evaporations caught, 20/20 cleared.
- [x] 16. Recorder smoke-tested on `tip_loss` and part of the nominal run: frames viewed; layout, framing (arm now visible) and stale-reading label fixed; red "True" cells suppressed while the pump is moving (`sim.pumping`).
- [ ] 17. Render all eight demo videos to `web/media`. Done: all play, posters exist, each outcome matches its title. Needs: 16.
- [x] 18. Produce labelled dataset sample images in `web/media/data`. Done: about 12 images, boxes checked by eye. Needs: dataset.
- [ ] 19. (`reports/notes.json` written except `videos` and `checklist`. Tool: `tools/build_results.mjs`, reads `reports/*.json`; exact interval checked for 18/20; not yet run on real reports, needs `reports/notes.json` for prose and videos) Write a tool that builds `web/data/results.json` from saved reports only, matching the fields in `pages.js`. Done: no hand-typed metric. Needs: 2 to 8, 13, 14, 17, 18.
- [ ] 20. Check Runs, Results, Data and Method pages. Done: all render, numbers equal the source reports. Needs: 19.
- [ ] 21. `tests/page.test.mjs` passes with the epoch-1 detector: nominal mix all match; tip loss, evaporation, wrong liquid, cap and phone flagged. REPEAT with final detector and thresholds; pen not yet covered.
- [ ] 22. Covered by `tests/page.test.mjs` (all presets step, recipe, valid and invalid worklist, cameras, box overlays, restart); passed with the epoch-1 detector. REPEAT with final models. The test needs `web/models/detector.onnx`, not committed until step 4.
- [x] 23. Overflow, keyboard focus, no-WebGL and no-WebAssembly are covered by `tests/page.test.mjs`. Results and Method pages viewed light at 1200 px and dark at 390 px: good.
- [x] 24. `docs/CHECKLIST.md`; the Method page shows the same file through `build_results.mjs`.
- [x] 25. README lists the commands and settings used.
- [ ] 26. Run the full test suite. Done: all pass. Needs: 22.
- [ ] 27. First private version created: slug `d07d631b-4396-4028-8f7c-54d1f0907423`, https://claude.ai/artifact/SkDt8U7vKdD5WUL6aiqBKx. In the viewer check the twin, WebGL and Rapier (WebAssembly) work. LIMIT: `.onnx` files are served as downloads: not to public-link visitors, so live camera checks are off for them; the page says so. Not disguised as another type on purpose. STILL TO DO: add videos, posters, final results.json, app.js, pages.js. Files left out: `render.html`, unused Isaac frames.
- [ ] 28. Verify the published files as far as tools allow. Done: file list complete; any part not checkable from here is reported to the user. Needs: 27.
- [ ] 29. Push the branch (works; push after every commit). Done: remote has the last commit. Needs: 26.
- [ ] 30. Final report to the user: outcomes, honest limits, artifact link, GitHub fix, AGPL note. Needs: 28, 29.

Outside this session (needs the lab): validation on real EVO 75 footage; measured dimensions, speeds and evaporation rates; calibrated cameras.

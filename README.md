# EVO 75 digital twin

A browser digital twin of the Tecan Freedom EVO 75 that generates its own labelled training images, and a
vision system, trained only on those images, that catches errors the robot cannot notice.

**Live site: https://gerdatherobot.github.io/LabRobotDigitalClone/**

```bash
npm install
npm start          # open http://127.0.0.1:8080
```

`web/` is a static site with no build step. Any static host can serve it. With GitHub Pages: Settings, Pages, Deploy from a
branch, this branch, folder `/ (root)`. The root `index.html` forwards to `web/`.

## What is in it

| Part | Where |
| --- | --- |
| Simulation core: controller, physical world, liquids, collisions, faults, protocols, `.gwl` import | `web/js/core/` |
| Rendering, domain randomisation, video recorder | `web/js/render/` |
| Geometry labels (boxes from object dimensions and camera matrix) | `web/js/core/geometry.js` |
| Verifier: networks in a worker, requirement rules, closed-loop trials | `web/js/vision/` |
| Page | `web/index.html`, `web/js/ui/` |
| Dataset, training, evaluation and video tools | `tools/` |
| Tests | `tests/` |

The controller and the world are separate on purpose. The controller works by dead reckoning from its script and
reports success. The world is changed only by geometry, liquid surfaces, evaporation and gravity. The verifier gets
camera images, the written specification and the controller's ledger, never the world.

## Reproduce the results

```bash
npm test
```

```bash
for s in "train 3000 100000" "val 240 500000" "test 300 600000"; do node tools/make_dataset.mjs dataset $s; done
```

```bash
pip install torch torchvision ultralytics onnx onnxruntime onnxslim
```

```bash
python tools/train_detector.py --data dataset --weights yolo11n.pt --epochs 16
```

That is about two hours on four CPU cores. Copy `runs/main/weights/best.onnx` to `web/models/detector.onnx`.

```bash
python tools/train_state.py --data dataset --epochs 24 --out web/models/state.onnx
```

Calibration trials set the thresholds. They use other seeds than the final trials:

```bash
node tools/eval_runs.mjs reports/calib_a.json 10 10000
```

```bash
node tools/eval_runs.mjs reports/calib_b.json 10 30000 --thresholds web/models/thresholds.json
```

Final trials, then the simple-rule comparison and the results file:

```bash
node tools/eval_runs.mjs reports/trials.json 20 20000 --thresholds web/models/thresholds.json
```

```bash
node tools/baselines.mjs reports/trials.json reports/baseline.json reports/calib_a.json reports/calib_b.json
```

```bash
node tools/record_demos.mjs web/media
```

```bash
node tools/build_results.mjs
```

Everything is seeded. Chromium with software WebGL is enough; no GPU is needed.

## Adding things

- **Protocol**: add a function to `web/js/core/protocols.js` with a set-up, steps and checkpoints, or load a Tecan `.gwl` worklist on the page.
- **Fault**: add a case to `applySetupFault` in `web/js/core/sim.js` and an entry in `web/js/core/faults.js`.
- **Labware**: add its dimensions to `vessels.js` or `layout.js`. Collision and labels follow from the same numbers.

## Limits

See the Method page and `docs/CHECKLIST.md`. The main one: no footage of the physical robot has been tested yet.

## Licence

GNU Affero General Public License v3.0, see `LICENSE`. The detector is fine-tuned from Ultralytics YOLO11n, which uses
the same licence. If you distribute a changed version, or let people use one over a network, you must offer them its source code.

The libraries in `web/vendor` keep their own licences: three.js (MIT), ONNX Runtime Web (MIT), Rapier (Apache-2.0). See
`web/vendor/THIRD-PARTY-LICENSES.txt`.

Tecan and Freedom EVO are trademarks of Tecan Group. This project is not affiliated with Tecan.

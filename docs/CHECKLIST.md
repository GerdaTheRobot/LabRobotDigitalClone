# Checklist

What was asked for, what was built, and how each part was checked. Open items are marked with an empty box.

## The twin
- [x] Freedom EVO 75 worktable, arm, channel, tips, labware and waste chute, viewable in a browser
- [x] Five working protocols: three-liquid mix, serial dilution, liposome preparation, colour matrix, and a pipetting worklist you can paste in
- [x] Liquid really moves: levels change in source, tip and destination, and the total volume is conserved (tested)
- [x] Colours mix according to the amounts (tested against the mixing ratios)
- [x] Ethanol and water evaporate by exposed area and air movement
- [x] Contact between arm, channel or tip and any object is detected and flagged (tested)
- [x] Used tips go down the waste chute (tested: chute count equals tips used)
- [x] The robot can believe it succeeded while the world disagrees, as when a tip falls off

## Training data
- [x] 3,540 labelled images, 92,507 training boxes in 14 classes
- [x] Every box is calculated from object dimensions and the camera, never from pixels
- [x] Boxes checked against an independent pixel-exact render: mean overlap 0.96

## Vision
- [x] Object detector trained on simulated images only
- [x] Second network reads fill level and colour
- [ ] Fill error under 2% for all liquids: missed. 1.5% for coloured, about 12% for colourless
- [x] Alarm thresholds set on calibration runs, then frozen
- [x] 280 final runs over seven failure modes: every fault caught, every clean run cleared
- [x] Compared with a fixed colour rule and an elapsed-time rule
- [x] Varied against fixed-look training scenes compared: varied scenes helped both networks
- [x] Tried without retraining on the supplied Isaac Sim video: 109 of 128 objects found
- [ ] Reliable detection of loose tips and spills: weak, see the Results page

## Needs your laboratory
- [ ] Test on real camera footage of the instrument
- [ ] Measure real dimensions, speeds and evaporation rates and enter them
- [ ] Mount and calibrate the cameras

# Machine Champions

**Can your machine get the cargo through the same obstacle course as everyone else’s?**

I co-built Machine Champions with a physics teacher to give students something to test, not just something to read. They start with the same parts and budget, predict what a change will do, then run a practice simulation and explain what actually happened. A bigger wheel or a stronger motor is not automatically a better design.

[Open the existing public game](https://machine-champions-ravneet.rvsin8.chatgpt.site). This source package is the browser-offline edition recovered from published Site v4 (`efbf27e16442fd5d07a9bc42678609842966a139`). The hosted room service and all classroom data are outside this export. It supports practice and the portable teacher workflow; shared rooms require the existing hosted edition.

![Actual 390-pixel Machine Champions workshop showing the Trail Scout sample design](docs/screenshots/anonymous-workshop-390px.jpg)

[Read the bounded verification report](docs/VERIFICATION.md).

## Build the offline game

Node 22.13 or newer:

```sh
npm ci
npm run build
npm test
```

Open `public/machine-champions-offline.html` in a desktop browser. The HTML needs no room code or server for practice. Unlock a design question by changing **one** thing, like wheel track or cargo height, then run the same course again.

## What the build actually does

The broader lesson can compare dynamics on land, in air, and on water. This implementation is the **land lab**: motorized wheels, suspension, ramps, floor friction, and a cargo box that must be carried or pushed to the finish. There are no playable flight or water lanes.

| Starter on the standard course | Cargo mode | Build points | Measured time |
|---|---|---:|---:|
| Trail Scout | Carry | 83 | 12.967 s |
| Summit Hauler | Carry | 95 | 12.483 s |
| Cargo Ram | Push | 69 | 13.050 s |

These times came from the application’s deterministic `mc-course-2` simulation, not a stopwatch or real vehicle. The test suite checks collisions, friction, four checkpoints, a shared distance coordinate, and sustained delivery of both vehicle and cargo. Its separate synthetic 100-entry benchmark exercised 300 physics attempts; it was **not a test of 100 live browsers or student outcomes**.

## Access and provenance

The editor offers a parts list, labeled position inputs and movement buttons so repositioning does not require dragging. There are keyboard undo shortcuts, reduced-motion styling, and a software 3D fallback. This is not a blanket accessibility claim.

The shipped code is a curated offline subset; dependency versions are unchanged from v4. The locally rebuilt HTML is not claimed byte-for-byte identical to the Site’s generated offline asset. The recorded lockfile audit flags a high-severity, transitive **build-tool** dependency, `source-map-js@1.2.1` (npm advisory 1241209, via PostCSS/Tailwind). Review and retest the toolchain update before public-source publication. No vulnerability fix is claimed in this snapshot.

### Grip Lab (review branch)
Open the offline build using `#grip-lab` or the Grip Lab link. Predict which tire-grip setting will move the cargo farther, then run the same Scout, cargo, obstacles and land course twice. The lab uses a 10-second cap and the actual Cannon physics engine. It records no classroom entries and does not change normal tournament settings or add air/water simulation.

`node tests/grip-check.mjs` checks the paired outcome and repeatability, unchanged standard physics, and rejection of invalid settings.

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
npm run typecheck
npm run build
npm test
```

Open `public/machine-champions-offline.html` in a desktop browser. The HTML needs no room code or server for practice. Unlock a design question by changing **one** thing, like wheel track or cargo height, then run the same course again.

## Try next: Grip Lab

Before touching the machine, ask the class which tires will carry the cargo farther. The [Grip Lab review build](https://github.com/rvsin8/machine-champions/tree/80ac496f7d592c0bdc141905b33fad99b3c2124e) runs the same Scout, cargo, and course with two grip settings. At the 10-second cutoff, lower grip reached 45.666 m and three checkpoints; standard grip reached 46.093 m and four. Neither delivered the cargo. The paired test runs as part of `npm test` in that review build. This is a land simulation, not a measured vehicle result or a change to the hosted game.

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

The shipped code is a curated offline subset; dependency versions are unchanged from v4. The locally rebuilt HTML is not claimed byte-for-byte identical to the Site’s generated offline asset. The recorded lockfile audit flags a high-severity, transitive **build-tool** dependency, `source-map-js@1.2.1` (npm advisory 1241209, via PostCSS/Tailwind). Review and retest a toolchain update before adopting it. No vulnerability fix is claimed in this snapshot.

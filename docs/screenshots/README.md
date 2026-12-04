# Screenshots

No screenshots have been taken yet. This is the list to shoot; once the images are in this folder, link them from the main `README.md` (its Screenshots section currently points here).

## What to capture

| File name | What to show |
|---|---|
| `01-workout.png` | An active session on the workout tab: an exercise card with the bar-and-plates drawing, a few sets marked done, the rest bookmark between two sets. |
| `02-gym.png` | The gym picker / a gym profile with its plates and machine increments. |
| `03-records.png` | The records tab with several lifts and one lift's history chart open. |
| `04-plan.png` | The plan tab on the schedule view, with planned and completed sessions. |
| `05-goals.png` | The plan tab on the goals view, with goals in progress. |
| `06-profile.png` | The profile tab: activity heatmap and body metrics. |
| `07-data-safety.png` | The data-safety pages in settings: backup folder, last backup time, CSV export, Strong / Hevy import. |
| `08-library.png` | The exercise library with body parts split into sub-regions. |

## Guidelines

- Use data that looks like real training; blur the numbers if you prefer, keep exercise names readable.
- Light theme by default; add a dark shot only where it shows something different.
- PNG, cropped to the app (no browser or OS chrome), width ≤ 1600 px, ≤ 400 KB each.
- Shoot every image at the same viewport so they line up side by side.

## How to capture

From the phone, with the app open on the screen you want (PowerShell 5.1's `>` re-encodes binary output, so write the file on the phone and pull it):

```powershell
adb shell screencap -p /sdcard/fitlog-shot.png
adb pull /sdcard/fitlog-shot.png docs\screenshots\01-workout.png
```

From the browser: run `npm run dev`, open http://localhost:3000 in DevTools device mode at a phone viewport, and use Chrome's "Capture screenshot" command.

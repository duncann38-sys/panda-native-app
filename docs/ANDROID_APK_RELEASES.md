# Android APK release register

    All timestamps are in Europe/London. Keep one entry per Android build, including cancelled and superseded builds. Record the exact app source commit and do not infer source freshness from the version code alone.

    | APK | Status | Source branch and commit | Source commit time | EAS build ID and start time | Artifact |
    |---|---|---|---|---|---|
    | 112 | Finished; last known complete app source | `panda-build-112` · `36280ca55dd4cae17536ab2d32bacfe2e339ab6a` | Tue 1 Dec 2026, 22:57:46 | `7d8f7387-30ed-439e-85fd-85dac1f7f319` · Tue 1 Dec 2026, 23:03:20 | [APK 112](https://expo.dev/artifacts/eas/bNH0oRCTPPAnw-Sjcf-iwjkoUYeLxX5TU5EvS5ayRpE.apk) |
    | 113 | Superseded; built from stale October `main`, do not distribute | `main` · `932bbf9a99e4f791baf14dda42fd3d0fdef9d29b` | Wed 2 Dec 2026, 00:53:28 | `f6a069c1-5859-4aa9-bbee-b2046fc98a6b` · Wed 2 Dec 2026, 00:54:35 | [Superseded APK 113](https://expo.dev/artifacts/eas/sPrl0KOhfULlL9aw1yOiP0R50chae-SGo5DTkwGanq0.apk) |
| 114 | Queued; versionCode 114 | `panda-build-114` · `3a3f48c6bf8093449cf37c6c6387b12bd3b8fb40` | Wed 2 Dec 2026, 01:40:08 Europe/London | `bae0274a-ae58-4d97-8609-34089f5fc846` · Wed 2 Dec 2026, 01:42:57 Europe/London | Pending |

    For each future APK, append its source commit, weekday/date/time, version code, EAS build ID, outcome, and artifact link. Mark a superseded build clearly; do not delete its history.

    Build 114 is based on the December 1 release source, preserving the Panda Me tab and Panda AI's 10-card/load-more flow. API retry-cache update `7df8eae277df97dc5d1ef78864e80a7bb6304f13` is deployed to Vercel (source commit time 2026-12-02T01:39:00Z).
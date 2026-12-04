---
"react-native-video-processing": patch
---

Plain file paths with characters such as `#`, `?`, `%` or spaces in them now work as sources. They were turned into `file://` URIs without encoding, so a path like `/videos/clip#1.mp4` was cut off at the `#`.

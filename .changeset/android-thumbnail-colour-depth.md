---
"react-native-video-processing": patch
---

Android thumbnails are now read at full 8-bit colour on Android 9 and later. They were decoded as 16-bit RGB565, which banded gradients and shifted colours by up to 8 levels.

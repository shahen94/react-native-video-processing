---
"react-native-video-processing": patch
---

Asking for the same remote video several times at once no longer fails with `E_SOURCE`. Each request downloaded its own copy and they collided when storing it; parallel requests now share one download. On iOS, cancelling a job while its source is downloading now rejects with `E_CANCELLED` instead of `E_SOURCE`.

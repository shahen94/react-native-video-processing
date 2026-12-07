---
"react-native-video-processing": minor
---

Adds the `useVideoProcessing(source)` hook, an alternative to `ProcessingBuilder` for components. It returns the current edit, the exported file's URI (`null` until it's exported), and the methods that change the edit. Calling a method again replaces what it set before, so it can be driven by a slider or a trimmer.

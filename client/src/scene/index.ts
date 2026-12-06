// Stub SceneAPI. The scene workstream (agy) replaces this file with the real three.js scene.
import type { SceneAPI } from './types';

export function createScene(): SceneAPI {
  return {
    async mount() {},
    setTable() {},
    async play() {},
    loop() { return () => {}; },
    onItemClick() {},
    onTargetClick() {},
    setReducedMotion() {},
    dispose() {},
  };
}

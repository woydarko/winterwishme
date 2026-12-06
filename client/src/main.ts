import { createScene } from './scene';

const canvas = document.getElementById('scene') as HTMLCanvasElement;
const scene = createScene();
await scene.mount(canvas);

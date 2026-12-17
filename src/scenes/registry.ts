import type { SceneDef } from './scene.js';

// Scenes register themselves here once their folders exist.
export const SCENES: SceneDef[] = [];
export function register(s: SceneDef) { SCENES.push(s); }

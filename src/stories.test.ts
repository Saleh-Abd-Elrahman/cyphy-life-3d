import { describe, expect, it } from 'vitest';
import projects from './projects.json';
import { STORY_PERIOD, buildStory } from './stories';
import type { Project } from './ui';

describe('stories', () => {
  it('every setup has a story that stays finite over its loop', async () => {
    for (const p of projects as Project[]) {
      const story = await buildStory(p.robot!, {}); // no CAD files: the code stand-ins
      expect(story, p.id).not.toBeNull();
      for (let t = 0; t <= STORY_PERIOD; t += 0.1) {
        story!.update(t);
        story!.root.updateMatrixWorld(true);
        story!.root.traverse((o) => expect(o.matrixWorld.elements.every(Number.isFinite), `${p.id} at ${t.toFixed(1)} s`).toBe(true));
      }
    }
  });
});

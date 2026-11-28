import { describe, expect, it } from 'vitest';
import type { SceneState } from '../scene.types';
import { DEFAULT_SCENE_STATE, Scene } from './scene';

const ruins: SceneState = {
  locationId: 'ruins',
  title: 'Ruins',
  summary: 'Broken pillars.',
  activeNpcIds: ['seer'],
  openThreads: ['the bell'],
  round: 1
};

describe('Scene', () => {
  it('starts at camp', () => {
    expect(Scene.default().toData()).toEqual(DEFAULT_SCENE_STATE);
  });

  it('takes the usable fields of a patch and keeps the rest', () => {
    expect(
      Scene.of(ruins)
        .updatedWith({
          locationId: '  ',
          title: 'Flooded Ruins',
          summary: '',
          activeNpcIds: [7, 'guard'],
          openThreads: 'not a list',
          round: 1.5
        })
        .toData()
    ).toEqual({
      locationId: 'ruins',
      title: 'Flooded Ruins',
      summary: '',
      activeNpcIds: ['7', 'guard'],
      openThreads: ['the bell'],
      round: 1
    });
    expect(Scene.of(ruins).updatedWith({ round: 0 }).toData().round).toBe(0);
    expect(Scene.of(ruins).updatedWith({ round: -1 }).toData().round).toBe(1);
  });

  it('refuses a scene without a location or a title', () => {
    expect(() => Scene.of({ ...ruins, title: ' ' }).updatedWith({ summary: 'Quiet.' })).toThrow(
      'Scene updates must include non-empty location and title'
    );
  });

  it('hands out its arrays as copies', () => {
    const scene = Scene.of(ruins);

    scene.toData().activeNpcIds.push('ghost');

    expect(scene.toData().activeNpcIds).toEqual(['seer']);
    expect(scene.equals(Scene.of({ ...ruins, activeNpcIds: ['seer'] }))).toBe(true);
  });
});

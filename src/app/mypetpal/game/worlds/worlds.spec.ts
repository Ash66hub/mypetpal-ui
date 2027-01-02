import { ITEMS, ItemAmount } from '../items/item-catalog';
import { stepReachedBy } from '../story/story-engine';
import { STORIES } from '../story/story-registry';
import { StoryDefinition } from '../story/story-types';
import {
  TilePoint,
  WORLD_LEGEND,
  buildWorldLayers,
  isBlockedTile
} from '../world/world-map';
import { canSpawnAt, entryPosition } from '../world/world-scene';
import { WorldDefinition } from './world-definition';
import { HOME_WORLD, WORLDS, findWorld } from './world-registry';

const keyOf = ({ col, row }: TilePoint) => `${col},${row}`;

/** Every tile the pet can get to on foot from the way in. */
function reachableTiles(world: WorldDefinition): Set<string> {
  const layers = buildWorldLayers(world.rows);
  const npcs = new Set(world.npcs.map(npc => keyOf(npc.tile)));
  const seen = new Set<string>();
  const queue = [world.entry];
  while (queue.length > 0) {
    const tile = queue.pop()!;
    const key = keyOf(tile);
    if (seen.has(key) || npcs.has(key) || isBlockedTile(layers, tile)) continue;
    seen.add(key);
    const { col, row } = tile;
    queue.push(
      { col: col + 1, row },
      { col: col - 1, row },
      { col, row: row + 1 },
      { col, row: row - 1 }
    );
  }
  return seen;
}

/** The ways the story can get from step `index - 1` to step `index`. */
function waysToReach(
  index: number,
  story: StoryDefinition,
  world: WorldDefinition
): string[] {
  const { id } = story.steps[index];
  const previous = story.steps[index - 1].id;
  return [
    ...Object.keys(story.npcs).filter(
      npcId => stepReachedBy(story.npcs[npcId].at[previous]) === id
    ),
    ...(story.finds ?? []).flatMap(rule =>
      'reaches' in rule && rule.reaches === id ? ['find'] : []
    ),
    ...(story.recipes ?? []).flatMap(r => (r.reaches === id ? ['recipe'] : [])),
    ...(world.exit?.reaches === id ? ['exit'] : []),
    ...(world.featureSteps?.includes(id) ? ['feature'] : [])
  ];
}

/** What has to be true of every world, so that adding one gets it checked. */
describe('worlds', () => {
  it('have unique ids, and the home world is one of them', () => {
    const ids = WORLDS.map(world => world.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(WORLDS).toContain(HOME_WORLD);
  });

  it('have between them every registered story, once each', () => {
    const told = WORLDS.flatMap(world => (world.story ? [world.story] : []));
    expect([...told].sort()).toEqual([...STORIES].sort());
    expect(new Set(STORIES.map(story => story.id)).size).toBe(STORIES.length);
  });

  for (const world of WORLDS) {
    describe(world.id, () => {
      const layers = buildWorldLayers(world.rows);
      const reachable = reachableTiles(world);

      it('has a map of known tiles, closed in on every side', () => {
        for (const row of world.rows) {
          for (const char of row) expect(WORLD_LEGEND[char]).toBeDefined();
        }
        for (const tile of reachable) {
          const [col, row] = tile.split(',').map(Number);
          expect(
            col > 0 &&
              row > 0 &&
              col < layers.width - 1 &&
              row < layers.height - 1
          )
            .withContext(`${tile} is on the edge`)
            .toBeTrue();
        }
      });

      it('lets the pet in', () => {
        expect(canSpawnAt(layers, world.npcs, entryPosition(world))).toBeTrue();
      });

      it('has characters with unique ids, something to say, and a way to them', () => {
        expect(new Set(world.npcs.map(npc => npc.id)).size).toBe(
          world.npcs.length
        );
        for (const { id, tile, greetings } of world.npcs) {
          expect(greetings.length).withContext(id).toBeGreaterThan(0);
          expect(isBlockedTile(layers, tile)).withContext(id).toBeFalse();
          const beside = [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1]
          ].map(([dc, dr]) =>
            keyOf({ col: tile.col + dc, row: tile.row + dr })
          );
          expect(beside.some(key => reachable.has(key)))
            .withContext(`${id} can be walked up to`)
            .toBeTrue();
        }
      });

      it('has the pet arrive from other worlds somewhere it can stand', () => {
        for (const [from, entry] of Object.entries(world.arrivals ?? {})) {
          expect(findWorld(from)).withContext(from).not.toBeNull();
          expect(canSpawnAt(layers, world.npcs, entryPosition({ entry })))
            .withContext(`arriving from ${from}`)
            .toBeTrue();
          expect(reachable.has(keyOf(entry)))
            .withContext(from)
            .toBeTrue();
        }
      });

      it('leads somewhere that exists, if anywhere', () => {
        const next = world.exit?.leadsTo;
        expect(next === undefined || findWorld(next) !== null).toBeTrue();
      });

      const { story } = world;
      if (!story) return;

      it('has a story told by characters who live there', () => {
        const ids = world.npcs.map(npc => npc.id);
        for (const id of Object.keys(story.npcs)) expect(ids).toContain(id);
      });

      it('has no em dashes in its dialogue', () => {
        expect(JSON.stringify(story.npcs)).not.toMatch(/[\u2013\u2014]/);
      });

      it('has a story that can be played to the end, one way at each step', () => {
        for (let i = 1; i < story.steps.length; i++) {
          expect(waysToReach(i, story, world).length)
            .withContext(`ways to reach ${story.steps[i].id}`)
            .toBe(1);
        }
      });

      it('only asks for items the player can have, and can carry', () => {
        const held = new Map<string, number>();
        const findable = new Set(
          (story.finds ?? []).flatMap(r => ('itemId' in r ? [r.itemId] : []))
        );
        const add = ({ itemId, quantity }: ItemAmount, sign: 1 | -1) => {
          held.set(itemId, (held.get(itemId) ?? 0) + sign * quantity);
        };
        for (const step of story.steps) {
          for (const need of step.takes ?? []) {
            expect(need.quantity).toBeLessThanOrEqual(
              ITEMS[need.itemId].maxQuantity ?? 1
            );
            if (findable.has(need.itemId)) continue;
            add(need, -1);
            expect(held.get(need.itemId))
              .withContext(`${need.itemId} for ${step.id}`)
              .toBeGreaterThanOrEqual(0);
          }
          for (const gift of step.gives ?? []) add(gift, 1);
        }
      });

      it('hides things only where the pet can get to them', () => {
        for (const rule of story.finds ?? []) {
          const spots = [...reachable].filter(tile => {
            const [col, row] = tile.split(',').map(Number);
            const { area } = rule;
            return (
              layers.ground[row][col] === rule.tile &&
              (!area ||
                (col >= area.from.col &&
                  col <= area.to.col &&
                  row >= area.from.row &&
                  row <= area.to.row))
            );
          });
          expect(spots.length).toBeGreaterThan(1);
        }
      });
    });
  }
});

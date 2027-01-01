import {
  NPC_NOTICE_RADIUS,
  NPC_SIGHT_HALF_WIDTH,
  NPC_SIGHT_RANGE,
  WORLD_NPCS,
  facingToward,
  noticesPet,
  npcFeet
} from './npcs';
import {
  WORLD_ROWS,
  WORLD_SPAWN_FROM_HOUSE,
  buildWorldLayers,
  isBlockedTile
} from './world-map';

describe('world characters', () => {
  const layers = buildWorldLayers();
  const step = {
    up: { col: 0, row: -1 },
    down: { col: 0, row: 1 },
    left: { col: -1, row: 0 },
    right: { col: 1, row: 0 }
  };

  it('have unique ids and something to say', () => {
    const ids = WORLD_NPCS.map(npc => npc.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const npc of WORLD_NPCS) {
      expect(npc.greetings.length).withContext(npc.id).toBeGreaterThan(0);
    }
  });

  it('stand on open ground, beside the road and facing it', () => {
    for (const npc of WORLD_NPCS) {
      expect(isBlockedTile(layers, npc.tile)).withContext(npc.id).toBeFalse();
      expect(WORLD_ROWS[npc.tile.row][npc.tile.col])
        .withContext(`${npc.id} is not on the road`)
        .not.toBe('=');
      const ahead = {
        col: npc.tile.col + step[npc.facing].col,
        row: npc.tile.row + step[npc.facing].row
      };
      expect(WORLD_ROWS[ahead.row][ahead.col])
        .withContext(`${npc.id} faces the road`)
        .toBe('=');
    }
  });

  it('are not in the way of the door', () => {
    for (const npc of WORLD_NPCS) {
      expect(npc.tile).not.toEqual(WORLD_SPAWN_FROM_HOUSE);
    }
  });

  describe('noticing the pet', () => {
    const npc = { x: 100, y: 100 };

    it('notices a pet close by, even behind them', () => {
      expect(
        noticesPet(npc, 'down', { x: 100, y: 100 - NPC_NOTICE_RADIUS + 1 })
      ).toBeTrue();
    });

    it('notices a pet straight ahead, within sight range', () => {
      expect(
        noticesPet(npc, 'down', { x: 100, y: 100 + NPC_SIGHT_RANGE - 1 })
      ).toBeTrue();
      expect(
        noticesPet(npc, 'right', { x: 100 + NPC_SIGHT_RANGE / 2, y: 100 })
      ).toBeTrue();
    });

    it('does not notice a pet beyond their sight, beside it, or behind them', () => {
      expect(
        noticesPet(npc, 'down', { x: 100, y: 100 + NPC_SIGHT_RANGE + 5 })
      ).toBeFalse();
      expect(
        noticesPet(npc, 'down', { x: 100 + NPC_SIGHT_HALF_WIDTH + 30, y: 180 })
      ).toBeFalse();
      expect(
        noticesPet(npc, 'down', { x: 100, y: 100 - NPC_SIGHT_RANGE / 2 })
      ).toBeFalse();
    });

    it('sees a pet walking along the road in front of each character', () => {
      for (const character of WORLD_NPCS) {
        const feet = npcFeet(character);
        const ahead = {
          x: feet.x + step[character.facing].col * 40,
          y: feet.y + step[character.facing].row * 40
        };
        expect(noticesPet(feet, character.facing, ahead))
          .withContext(character.id)
          .toBeTrue();
      }
    });
  });

  it('turn to face whatever they look at', () => {
    expect(facingToward(10, 2)).toBe('right');
    expect(facingToward(-10, 2)).toBe('left');
    expect(facingToward(1, -10)).toBe('up');
    expect(facingToward(1, 10)).toBe('down');
  });
});

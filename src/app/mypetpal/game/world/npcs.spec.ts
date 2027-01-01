import {
  NPC_NOTICE_RADIUS,
  NPC_SIGHT_HALF_WIDTH,
  NPC_SIGHT_RANGE,
  facingToward,
  noticesPet,
  npcToTalkTo,
  NPC_TALK_RADIUS
} from './npcs';

describe('world characters', () => {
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
  });

  it('can be talked to only from close by, the closest one first', () => {
    const near = { feet: { x: 100, y: 100 } };
    const far = { feet: { x: 130, y: 100 } };
    expect(npcToTalkTo([far, near], { x: 110, y: 100 })).toBe(near);
    expect(npcToTalkTo([far, near], { x: 125, y: 100 })).toBe(far);
    expect(
      npcToTalkTo([near], { x: 100 + NPC_TALK_RADIUS + 1, y: 100 })
    ).toBeNull();
  });

  it('turn to face whatever they look at', () => {
    expect(facingToward(10, 2)).toBe('right');
    expect(facingToward(-10, 2)).toBe('left');
    expect(facingToward(1, -10)).toBe('up');
    expect(facingToward(1, 10)).toBe('down');
  });
});

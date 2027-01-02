import { PERFECT_PX, land, sandcastleExp } from './sandcastle-stack-scene';

describe('Sandcastle Stack', () => {
  const below = { left: 100, width: 200 };

  it('keeps the part of a block that lands on the one below', () => {
    expect(land(150, 200, below)).toEqual({
      left: 150,
      width: 150,
      isPerfect: false
    });
    expect(land(40, 200, below)).toEqual({
      left: 100,
      width: 140,
      isPerfect: false
    });
  });

  it('lines up a block that lands just right, and keeps it whole', () => {
    expect(land(100 + PERFECT_PX, 200, below)).toEqual({
      left: 100,
      width: 200,
      isPerfect: true
    });
    expect(land(100 - PERFECT_PX - 1, 200, below)?.isPerfect).toBeFalse();
  });

  it('lets a block that misses altogether fall', () => {
    expect(land(300, 80, below)).toBeNull();
    expect(land(10, 90, below)).toBeNull();
  });

  it('gives the same EXP as the API: 2 for every 10 points, up to 200', () => {
    expect(sandcastleExp(9)).toBe(0);
    expect(sandcastleExp(250)).toBe(50);
    expect(sandcastleExp(100_000)).toBe(200);
  });
});

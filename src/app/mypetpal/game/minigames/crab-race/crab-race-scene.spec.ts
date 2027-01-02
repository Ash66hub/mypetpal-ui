import { FREE_PLAY_GOAL, RACE_MS, crabRaceExp } from './crab-race-scene';

describe('the Crab Race', () => {
  it('gives the same EXP as the API: 2 for every 50 points, up to 200', () => {
    expect(crabRaceExp(0)).toBe(0);
    expect(crabRaceExp(49)).toBe(0);
    expect(crabRaceExp(1000)).toBe(40);
    expect(crabRaceExp(100_000)).toBe(200);
  });

  it('can be won in free play by running alone, if nothing hits the crab', () => {
    // Running gets 22 points a second at first, and 34 by the end
    const runningAlone = ((22 + 34) / 2) * (RACE_MS / 1000);
    expect(runningAlone).toBeGreaterThan(FREE_PLAY_GOAL);
    expect(runningAlone).toBeLessThan(FREE_PLAY_GOAL * 1.5);
  });
});

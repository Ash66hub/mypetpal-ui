/** The mini-games there are, by the name the game component opens them with. */
export type MinigameId = 'avoid-the-junk' | 'crab-race' | 'sandcastle-stack';

/** How a mini-game went, once it's closed. */
export interface MinigameResult {
  /**
   * The EXP earned over every round played, once the API has given it. Rejects if some of it
   * couldn't be saved.
   */
  exp: Promise<number>;
  /** It was played for a target score, and got there. */
  reachedTarget?: boolean;
}

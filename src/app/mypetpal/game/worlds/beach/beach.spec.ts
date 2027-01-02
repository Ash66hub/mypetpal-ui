import { NEW_PROGRESS, GameProgress } from '../../progress/game-progress';
import { GroundSearch } from '../../story/ground-search';
import {
  availableRecipes,
  nextBeatNpc,
  talkTo,
  unlockedMinigames
} from '../../story/story-engine';
import { STORIES } from '../../story/story-registry';
import { LOW_TIDE_MS } from '../../world/tide';
import {
  BoatCrossing,
  findBoatRoute
} from '../../world/features/boat-crossing';
import { DistantIsland } from '../../world/features/distant-island';
import { Ferry, findPier, isAtBerth } from '../../world/features/ferry';
import { findLighthouse, isAtDoor } from '../../world/features/lighthouse';
import { Stowaway } from '../../world/features/stowaway';
import {
  SOLID_TILES,
  WORLD_TILE_SIZE,
  WorldTile,
  buildWorldLayers,
  isBlockedTile,
  trunkCollider
} from '../../world/world-map';
import { MEADOW } from '../meadow/meadow-world';
import { BEACH } from './beach-world';
import { BEACH_STORY } from './beach-story';

const at = (stepId: string, bag: GameProgress['bag'] = {}): GameProgress => ({
  ...NEW_PROGRESS,
  stories: { meadow: 'Crossed', beach: stepId },
  bag
});
const firstLine = (npcId: string, stepId: string) => {
  const cue = talkTo(BEACH_STORY, npcId, at(stepId))!.cues[0];
  return 'say' in cue ? cue.say : '';
};

describe('the beach', () => {
  const layers = buildWorldLayers(BEACH.rows);
  const groundAt = (col: number, row: number) => BEACH.rows[row][col];

  it('is where the boat from the meadow goes', () => {
    expect(MEADOW.exit?.leadsTo).toBe('beach');
  });

  it('has the pet get out of the boat onto the dock, and walk down it to the shore', () => {
    const { col, row } = BEACH.entry;
    const route = findBoatRoute(layers);
    expect(route.heading).toBe(-1);
    expect(route.mooring).toEqual({ col, row: row - 1 });
    expect(groundAt(route.shore.col, route.shore.row)).toBe('.');
  });

  it('has a grassy bank along the river, and the sand down by the sea', () => {
    const bank = BEACH.rows.findIndex(row => !row.includes('W'));
    // Beside the dock, which meets the bank itself
    const col = BEACH.entry.col - 2;
    expect(layers.ground[bank][col]).toBe(WorldTile.GrassShore);
    const sea = BEACH.rows.findIndex((row, i) => i > bank && row[col] === 'O');
    expect(BEACH.rows[sea - 1][col]).not.toBe('.');
  });

  it('has a sea that looks different from the river', () => {
    const tiles = new Set(layers.obstacles.flat());
    expect(tiles.has(WorldTile.Sea) || tiles.has(WorldTile.SeaCalm)).toBeTrue();
    const river = layers.obstacles[0];
    expect(
      river.every(tile => tile !== WorldTile.Sea && tile !== WorldTile.SeaCalm)
    ).toBeTrue();
  });

  it('has a boat back to the meadow, which lands on its dock', () => {
    const boat = BEACH.createFeatures!().find(
      feature => feature instanceof BoatCrossing
    );
    expect(boat).toBeDefined();
    const dock = MEADOW.arrivals?.['beach'];
    expect(dock && MEADOW.rows[dock.row][dock.col]).toBe('d');
  });

  it('has Pepper hiding in the boat until he has jumped out', () => {
    const stowaway = BEACH.createFeatures!().find(
      feature => feature instanceof Stowaway
    );
    expect(stowaway).toBeDefined();
    // He lands beside the foot of the dock, out of the way
    const pepper = BEACH.npcs.find(npc => npc.id === 'pepper')!;
    const { shore } = findBoatRoute(layers);
    expect(pepper.tile).not.toEqual(shore);
    expect(
      Math.abs(pepper.tile.col - shore.col) +
        Math.abs(pepper.tile.row - shore.row)
    ).toBe(1);
  });

  it('lets the pet walk behind the lighthouse, which only blocks at its base', () => {
    const door = BEACH.rows.findIndex(row => row.includes('L'));
    const col = BEACH.rows[door].indexOf('L');
    expect(isBlockedTile(layers, { col, row: door })).toBeTrue();
    expect(isBlockedTile(layers, { col, row: door - 1 })).toBeFalse();
    expect(isBlockedTile(layers, { col, row: door - 2 })).toBeFalse();
  });

  it('has waves breaking where the sea meets the sand', () => {
    const shore = layers.ground.flat().filter(tile => tile === WorldTile.Surf);
    expect(shore.length).toBeGreaterThan(10);
  });

  it('has tide pools, the sand bar and a lighthouse with a door', () => {
    const rows = BEACH.rows.join('\n');
    expect(rows).toContain('p');
    expect(rows).toContain('w');
    expect(rows).toMatch(/l[^]*I[^]*L/);
  });

  it('starts with Pepper, then leaves everyone to their default lines', () => {
    expect(nextBeatNpc(BEACH_STORY, at('NotStarted'))).toBe('pepper');
    expect(firstLine('pepper', 'NotStarted')).toContain('SURPRISE');
    expect(firstLine('pepper', 'MetPepper')).toContain('lifeguard');
    expect(firstLine('coral', 'NotStarted')).toContain('watch the tide');
    expect(firstLine('pebble', 'MetPepper')).toContain('looking at shells');
  });

  describe("Coral's shells", () => {
    const coral = (stepId: string, shells = 0) =>
      talkTo(BEACH_STORY, 'coral', at(stepId, { seashell: shells }))!;
    const says = (stepId: string, shells = 0) =>
      JSON.stringify(coral(stepId, shells).cues);

    it('are asked for once Pepper has sent the pet to her', () => {
      expect(nextBeatNpc(BEACH_STORY, at('MetPepper'))).toBe('coral');
      expect(says('MetPepper')).toContain('5 Seashells');
      expect(coral('MetPepper').next).toBe('CollectingShells');
    });

    it('are waited for, without a "!", until there are 5', () => {
      expect(says('CollectingShells', 4)).toContain('How many');
      expect(coral('CollectingShells', 4).next).toBeUndefined();
      expect(
        nextBeatNpc(BEACH_STORY, at('CollectingShells', { seashell: 4 }))
      ).toBeNull();
    });

    it('get the pet the Tide Chart', () => {
      expect(says('CollectingShells', 5)).toContain('Tide Chart');
      expect(coral('CollectingShells', 5).next).toBe('ShellsReturned');
      expect(
        nextBeatNpc(BEACH_STORY, at('CollectingShells', { seashell: 5 }))
      ).toBe('coral');
      expect(says('ShellsReturned')).toContain('Safety first');
    });

    it('turn up in the tide pools, only at low tide, while she wants them', () => {
      const pool = { col: 40, row: 12 };
      expect(BEACH.rows[pool.row][pool.col]).toBe('p');
      const search = (stepId: string, now: number, shells = 0) =>
        new GroundSearch(BEACH_STORY, () => 0).search(
          pool,
          WorldTile.TidePool,
          at(stepId, { seashell: shells }),
          now
        );
      expect(search('MetPepper', 0)).toBeNull();
      expect(search('CollectingShells', 0)).not.toBeNull();
      expect(search('CollectingShells', LOW_TIDE_MS)).toBeNull();
      expect(search('CollectingShells', 0, 5)).toBeNull();
      expect(search('ShellsReturned', 0)).toBeNull();
    });
  });

  it('has palms that only block at the trunk, so the pet can walk behind them', () => {
    expect(SOLID_TILES).not.toContain(WorldTile.Palm);
    const trunk = trunkCollider(WorldTile.Palm)!;
    expect(trunk.width * trunk.height).toBeLessThan(
      (WORLD_TILE_SIZE * WORLD_TILE_SIZE) / 4
    );
  });

  describe('the lighthouse key', () => {
    it("is in Skipper's story, who sends the pet to Dune", () => {
      expect(nextBeatNpc(BEACH_STORY, at('ShellsReturned'))).toBe('skipper');
      const tale = JSON.stringify(
        talkTo(BEACH_STORY, 'skipper', at('ShellsReturned'))
      );
      expect(tale).toContain('Big Storm');
      expect(tale).toContain('**Dune**');
      expect(firstLine('skipper', 'MetPepper')).toContain('Back in my day');
      expect(firstLine('skipper', 'HeardTale')).toContain('**Lens**');
    });

    it('is won from Dune in the Crab Race', () => {
      expect(nextBeatNpc(BEACH_STORY, at('HeardTale'))).toBe('dune');
      const { challenge } = talkTo(BEACH_STORY, 'dune', at('HeardTale'))!;
      expect(challenge?.minigame).toBe('crab-race');
      expect(challenge?.targetScore).toBe(2000);
      expect(
        JSON.stringify(talkTo(BEACH_STORY, 'dune', at('HeardTale')))
      ).toContain('my friend **Shelly the crab**');
      expect(challenge?.reaches).toBe('HasKey');
      expect(JSON.stringify(challenge?.won)).toContain('Lighthouse Key');
      expect(firstLine('dune', 'HasKey')).toContain('sulking');
    });
  });

  it('has driftwood at the top of the beach at high tide, from the start', () => {
    const sand = { col: 20, row: 33 };
    expect(BEACH.rows[sand.row][sand.col]).toBe('s');
    expect(BEACH.rows[sand.row + 2][sand.col]).toBe('w');
    const search = (stepId: string, now: number, tile = sand) =>
      new GroundSearch(BEACH_STORY, () => 0).search(
        tile,
        WorldTile.Sand,
        at(stepId),
        now
      );
    expect(search('NotStarted', LOW_TIDE_MS)).not.toBeNull();
    expect(search('HeardTale', LOW_TIDE_MS)).not.toBeNull();
    expect(search('HeardTale', 0)).toBeNull();
    // Not up by the shacks
    expect(search('HeardTale', LOW_TIDE_MS, { col: 20, row: 20 })).toBeNull();
  });

  describe('the message in a bottle', () => {
    const search = (stepId: string, now: number, tile = { col: 20, row: 35 }) =>
      new GroundSearch(BEACH_STORY, () => 0).search(
        tile,
        WorldTile.WetSand,
        at(stepId),
        now
      );

    it('washes up on the tide line at low tide, once Dune has given up the key', () => {
      expect(BEACH.rows[35][20]).toBe('w');
      expect(search('HeardTale', 0)).toBeNull();
      const found = search('HasKey', 0);
      expect(found && 'reaches' in found ? found.reaches : null).toBe(
        'HasBottle'
      );
      expect(search('HasKey', LOW_TIDE_MS)).toBeNull();
      expect(search('HasBottle', 0)).toBeNull();
      // Not out on the sand bar
      expect(search('HasKey', 0, { col: 30, row: 38 })).toBeNull();
    });

    it("has Biscuit's letter, which Pepper reads, and the first map piece", () => {
      expect(nextBeatNpc(BEACH_STORY, at('HasKey'))).toBeNull();
      expect(firstLine('pepper', 'HasKey')).toContain('low tide');
      expect(nextBeatNpc(BEACH_STORY, at('HasBottle'))).toBe('pepper');
      const letter = JSON.stringify(
        talkTo(BEACH_STORY, 'pepper', at('HasBottle'))
      );
      expect(letter).toContain('**Biscuit**');
      expect(letter).toContain('three acorns');
      expect(letter).toContain('Map Piece (1/3)');
      expect(firstLine('pepper', 'ReadLetter')).toContain('**Kelp**');
    });

    it('leads to Kelp, who gives the second piece and points to Marina', () => {
      expect(nextBeatNpc(BEACH_STORY, at('ReadLetter'))).toBe('kelp');
      const secret = JSON.stringify(
        talkTo(BEACH_STORY, 'kelp', at('ReadLetter'))
      );
      expect(secret).toContain('Map Piece (2/3)');
      expect(secret).toContain("**Marina's** sandcastle");
      expect(firstLine('kelp', 'HeardTale')).toContain("I'm not here");
      expect(firstLine('kelp', 'HasPiece2')).toContain('last piece');
    });
  });

  it('puts the Crab Race in the mini-games panel only once Dune has been beaten', () => {
    const unlocked = (stepId: string) => unlockedMinigames(at(stepId), STORIES);
    expect(unlocked('NotStarted')).toEqual(['avoid-the-junk']);
    expect(unlocked('HeardTale')).not.toContain('crab-race');
    expect(unlocked('HasKey')).toContain('crab-race');
    expect(unlocked('HasPiece2')).toContain('crab-race');
    // Not until Marina's castle has been rebuilt
    expect(unlocked('HasPiece2')).not.toContain('sandcastle-stack');
    expect(unlocked('HasPiece3')).toContain('sandcastle-stack');
  });

  describe("Marina's map piece", () => {
    it('is under her sandcastle, which stands beside her', () => {
      const marina = BEACH.npcs.find(npc => npc.id === 'marina')!;
      const { col, row } = marina.tile;
      expect(BEACH.rows[row][col - 1]).toBe('c');
      expect(isBlockedTile(layers, { col: col - 1, row })).toBeTrue();
    });

    it('is won by rebuilding her castle in Sandcastle Stack', () => {
      expect(nextBeatNpc(BEACH_STORY, at('HasPiece2'))).toBe('marina');
      const { challenge } = talkTo(BEACH_STORY, 'marina', at('HasPiece2'))!;
      expect(challenge?.minigame).toBe('sandcastle-stack');
      expect(challenge?.targetScore).toBe(250);
      expect(challenge?.reaches).toBe('HasPiece3');
      expect(JSON.stringify(challenge?.won)).toContain('Map Piece (3/3)');
      expect(JSON.stringify(challenge?.lost)).toContain('WONKY');
      expect(firstLine('marina', 'HasPiece3')).toContain('gorgeous');
    });

    it('goes together with the other two in the bag, into the treasure map', () => {
      const pieces = { 'map-piece': 3 };
      const [recipe] = availableRecipes(STORIES, at('HasPiece3', pieces), 1);
      expect(recipe.recipe.label).toBe('Piece Together Map');
      expect(recipe.recipe.shownWith).toBe('map-piece');
      expect(recipe.canMake).toBeTrue();
      expect(recipe.requirements[0].text).toBe('3 map pieces (you have 3)');
      expect(
        availableRecipes(STORIES, at('HasPiece3', { 'map-piece': 2 }), 1)[0]
          .canMake
      ).toBeFalse();
      expect(firstLine('pepper', 'HasPiece3')).toContain('**Bag**');
      expect(firstLine('pepper', 'HasTreasureMap')).toContain('**shovel**');
      expect(firstLine('kelp', 'HasTreasureMap')).toContain('PROMISED');
    });
  });

  describe('the lighthouse lens', () => {
    const search = (
      stepId: string,
      tile: { col: number; row: number },
      ground: WorldTile,
      now = 0,
      using: 'shovel' | null = null
    ) =>
      new GroundSearch(BEACH_STORY, () => 0).search(
        tile,
        ground,
        at(stepId),
        now,
        using
      );
    const reaches = (found: ReturnType<typeof search>) =>
      found && 'reaches' in found ? found.reaches : null;

    it("needs Pebble's shovel, which she lends once Sir Pinch is found", () => {
      expect(nextBeatNpc(BEACH_STORY, at('HasTreasureMap'))).toBe('pebble');
      expect(firstLine('pebble', 'HasTreasureMap')).toContain('**shovel**');
      expect(firstLine('pebble', 'SearchingForPinch')).toContain('Sir Pinch');
      expect(nextBeatNpc(BEACH_STORY, at('FoundPinch'))).toBe('pebble');
      expect(
        JSON.stringify(talkTo(BEACH_STORY, 'pebble', at('FoundPinch')))
      ).toContain('Received Shovel');
      expect(firstLine('pebble', 'HasShovel')).toContain('waved a claw');
    });

    it('has Sir Pinch in the deepest tide pool, at low tide', () => {
      const deepest = { col: 40, row: 31 };
      const first = { col: 40, row: 12 };
      expect(BEACH.rows[deepest.row][deepest.col]).toBe('p');
      expect(
        reaches(search('SearchingForPinch', deepest, WorldTile.TidePool))
      ).toBe('FoundPinch');
      expect(search('SearchingForPinch', first, WorldTile.TidePool)).toBeNull();
      expect(
        search('SearchingForPinch', deepest, WorldTile.TidePool, LOW_TIDE_MS)
      ).toBeNull();
      expect(search('HasTreasureMap', deepest, WorldTile.TidePool)).toBeNull();
    });

    it('is dug up in the wet sand straight south of the middle of the three palms', () => {
      const palms = BEACH.rows.findIndex(row =>
        /P...P...P/.test(row.slice(10))
      );
      const middle = BEACH.rows[palms].indexOf('P', 15);
      const wet = BEACH.rows.findIndex(
        (row, i) => i > palms && row[middle] === 'w'
      );
      const x = { col: middle, row: wet };
      const dig = (stepId: string, now = 0, tile = x) =>
        search(stepId, tile, WorldTile.WetSand, now, 'shovel');
      expect(reaches(dig('HasShovel'))).toBe('HasLens');
      // Only with the shovel out, at low tide, once Pebble has lent it
      expect(search('HasShovel', x, WorldTile.WetSand)).toBeNull();
      expect(dig('HasShovel', LOW_TIDE_MS)).toBeNull();
      expect(dig('FoundPinch')).toBeNull();
      // Anywhere else in the wet sand, the shovel just turns up the odd shell
      const elsewhere = dig('HasShovel', 0, { col: 10, row: wet });
      expect(elsewhere && 'itemId' in elsewhere ? elsewhere.itemId : null).toBe(
        'seashell'
      );
      expect(
        search('HasShovel', { col: 10, row: 20 }, WorldTile.Sand, 0, 'shovel')
      ).toBeNull();
    });

    it("turns out to be Skipper's, who buried it himself, and then wants driftwood", () => {
      expect(nextBeatNpc(BEACH_STORY, at('HasLens'))).toBe('skipper');
      const remembers = JSON.stringify(
        talkTo(BEACH_STORY, 'skipper', at('HasLens'))
      );
      expect(remembers).toContain('That was ME');
      expect(remembers).toContain("You'll need some **Driftwood**");
      expect(remembers).toContain('**Level 10**');
      expect(firstLine('skipper', 'SearchingForPinch')).toContain('**Lens**');
      expect(firstLine('skipper', 'LensReturned')).toContain('Forty summers');
      expect(firstLine('kelp', 'HasShovel')).toContain('PROMISED');
      expect(firstLine('kelp', 'LensReturned')).toContain('Not gold');
    });
  });

  describe('the finale', () => {
    it('repairs the lighthouse from the bag, with driftwood, at level 10', () => {
      const wood = (driftwood: number, level: number) =>
        availableRecipes(
          STORIES,
          at('LensReturned', { driftwood, 'lighthouse-key': 1 }),
          level
        )[0];
      const repair = wood(15, 10);
      expect(repair.recipe.label).toBe('Repair Lighthouse');
      expect(repair.recipe.shownWith).toBe('lighthouse-key');
      expect(repair.canMake).toBeTrue();
      expect(wood(14, 10).canMake).toBeFalse();
      expect(wood(15, 9).canMake).toBeFalse();
    });

    it('lights the lighthouse through its door, at the end of the sand bar', () => {
      const spot = findLighthouse(layers);
      expect(BEACH.rows[spot.door.row][spot.door.col]).toBe('L');
      expect(BEACH.rows[spot.lantern.row][spot.lantern.col]).toBe('l');
      expect(isBlockedTile(layers, spot.front)).toBeFalse();
      const below = (spot.door.row + 1) * WORLD_TILE_SIZE;
      const x = (spot.door.col + 0.5) * WORLD_TILE_SIZE;
      expect(isAtDoor(spot, { x, y: below + 3 })).toBeTrue();
      expect(isAtDoor(spot, { x, y: below + 20 })).toBeFalse();
      expect(BEACH.featureSteps).toEqual(['LighthouseLit']);
    });

    it('has a pier for the ferry, out into the sea, and leaves on it', () => {
      const pier = findPier(layers);
      expect(BEACH.rows[pier.end.row][pier.end.col]).toBe('d');
      expect(BEACH.rows[pier.berth.row][pier.berth.col]).toBe('O');
      // Up the pier, back onto the beach
      expect(BEACH.rows[pier.end.row - 4][pier.end.col]).toBe('s');
      const pierEnd = pier.berth.row * WORLD_TILE_SIZE;
      const x = (pier.berth.col + 0.5) * WORLD_TILE_SIZE;
      expect(isAtBerth(pier, { x, y: pierEnd - 2 })).toBeTrue();
      expect(isAtBerth(pier, { x, y: pierEnd - 20 })).toBeFalse();
      expect(BEACH.exit?.reaches).toBe('Departed');
      // The boat up the river still goes from the river's dock
      expect(findBoatRoute(layers).heading).toBe(-1);
    });

    it('has the ferry come from Misty Isle, out to sea and away from the lighthouse', () => {
      const features = BEACH.createFeatures!();
      const island = features.find(
        f => f instanceof DistantIsland
      ) as unknown as {
        options: { at: { col: number; row: number } };
      };
      const ferry = features.find(f => f instanceof Ferry) as unknown as {
        options: { home: { col: number; row: number } };
      };
      expect(ferry.options.home).toEqual(island.options.at);
      const { col, row } = island.options.at;
      expect(BEACH.rows[row][col]).toBe('O');
      const lighthouse = findLighthouse(layers).door;
      expect(col).toBeLessThan(lighthouse.col - 15);
      expect(
        JSON.stringify(talkTo(BEACH_STORY, 'skipper', at('ShellsReturned')))
      ).toContain('**Misty Isle**');
      expect(BEACH.exit?.card.message).toContain('Misty Isle');
    });

    it('has everyone say goodbye once the light is on', () => {
      expect(firstLine('pepper', 'LighthouseRepaired')).toContain(
        '**sand bar**'
      );
      for (const id of [
        'pepper',
        'coral',
        'skipper',
        'dune',
        'kelp',
        'marina',
        'pebble'
      ]) {
        expect(firstLine(id, 'LighthouseLit'))
          .withContext(id)
          .toBe(firstLine(id, 'Departed'));
      }
      expect(firstLine('pepper', 'LighthouseLit')).toContain('three acorns');
      expect(firstLine('skipper', 'LighthouseLit')).toContain(
        'Look at her shine'
      );
    });
  });
});

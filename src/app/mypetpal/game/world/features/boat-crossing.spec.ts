import { WORLD_TILE_SIZE, buildWorldLayers } from '../world-map';
import { findBoatRoute, isAtBoat } from './boat-crossing';

describe('findBoatRoute', () => {
  it('goes from the shore, along the dock and over the water', () => {
    const layers = buildWorldLayers(['...', 'WdW', 'WdW', 'WWW', 'WWW', 'sss']);
    expect(findBoatRoute(layers)).toEqual({
      shore: { col: 1, row: 0 },
      mooring: { col: 1, row: 3 },
      landing: { col: 1, row: 4 },
      heading: 1
    });
  });

  it('also goes up the map, from a dock leading up off the shore', () => {
    const layers = buildWorldLayers(['WWW', 'WWW', 'WdW', 'WdW', 'sss']);
    expect(findBoatRoute(layers)).toEqual({
      shore: { col: 1, row: 4 },
      mooring: { col: 1, row: 1 },
      landing: { col: 1, row: 0 },
      heading: -1
    });
  });

  it('counts the pet as in a boat up the map only right at the end of the dock', () => {
    const layers = buildWorldLayers(['WWW', 'WWW', 'WdW', 'WdW', 'sss']);
    const route = findBoatRoute(layers);
    const x = 1.5 * WORLD_TILE_SIZE;
    const dockEnd = 2 * WORLD_TILE_SIZE;
    expect(isAtBoat(route, { x, y: dockEnd + 4 })).toBeTrue();
    expect(isAtBoat(route, { x, y: dockEnd + 12 })).toBeFalse();
  });

  it('counts the pet as in the boat only right at the end of the dock', () => {
    const layers = buildWorldLayers(['...', 'WdW', 'WdW', 'WWW', 'sss']);
    const route = findBoatRoute(layers);
    const x = 1.5 * WORLD_TILE_SIZE;
    const dockEnd = 3 * WORLD_TILE_SIZE;
    expect(isAtBoat(route, { x, y: dockEnd - 4 })).toBeTrue();
    expect(isAtBoat(route, { x, y: dockEnd - 12 })).toBeFalse();
    expect(isAtBoat(route, { x, y: WORLD_TILE_SIZE + 4 })).toBeFalse();
    expect(isAtBoat(route, { x: 4, y: dockEnd - 4 })).toBeFalse();
  });

  it('says what is wrong with a map it cannot be used on', () => {
    expect(() => findBoatRoute(buildWorldLayers(['...', 'WWW']))).toThrowError(
      /needs a dock/
    );
    expect(() => findBoatRoute(buildWorldLayers(['...', '.d.']))).toThrowError(
      /end in water/
    );
  });
});

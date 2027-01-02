import { StoryView, WorldContext } from '../world-feature';
import { buildWorldLayers } from '../world-map';
import { Stowaway } from './stowaway';

describe('Stowaway', () => {
  const layers = buildWorldLayers(['WWW', 'WdW', 'WdW', 'sss', 'sss']);
  let story: StoryView;
  let hidden: boolean[];
  let talked: string[];
  let stowaway: Stowaway;

  const context = (): WorldContext =>
    ({
      layers,
      get story() {
        return story;
      },
      // On the sand, off the dock, but too far from the boat to jump
      petTile: () => ({ col: 1, row: 4 }),
      petFeet: () => ({ x: 48, y: 1000 }),
      npc: () => ({
        sprite: {},
        feet: { x: 48, y: 112 },
        setHidden: (isHidden: boolean) => hidden.push(isHidden)
      }),
      talkTo: (id: string) => talked.push(id)
    }) as unknown as WorldContext;

  const at = (stepReached: boolean, isReady = true): StoryView => ({
    beatNpcId: null,
    isBeatMarked: false,
    hasReached: () => stepReached,
    isReady
  });

  beforeEach(() => {
    hidden = [];
    talked = [];
    story = at(false, false);
    stowaway = new Stowaway({ npcId: 'pepper', hidesUntil: 'MetPepper' });
    stowaway.create(context());
  });

  it("stays hidden while the story is loading, and doesn't jump out yet", () => {
    stowaway.storyChanged();
    stowaway.update();
    expect(hidden).toEqual([true]);
  });

  it("comes out without jumping once the story says he's been met", () => {
    stowaway.storyChanged();
    story = at(true);
    stowaway.storyChanged();
    stowaway.update();
    expect(hidden).toEqual([true, false]);
    expect(talked).toEqual([]);
  });

  it('shows up once the pet is off the dock, if he has yet to be met', () => {
    story = at(false);
    stowaway.storyChanged();
    stowaway.update();
    // Too far from the boat to jump, so he's just there
    expect(hidden).toEqual([true, false]);
  });
});

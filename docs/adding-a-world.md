# Adding a world

A world is a folder of data under `src/app/mypetpal/game/worlds/`. The scene, dialogue, bag and
saving work from that data, so a new world shouldn't need changes to any of them.

Use `worlds/meadow/` as the example.

## In the UI

1. **Map**: `<name>-map.ts`. One character per tile; `WORLD_LEGEND` in `world/world-map.ts` says what
   each means. Leave about six rows and columns of scenery around where the pet can go, as the camera
   stops at the edges.
2. **Characters**: `<name>-npcs.ts`. Each is a recoloured pet with a place to stand.
3. **Story**: `<name>-story.ts`, using `defineStory`. A list of `steps` in order, and what moves the
   player from each to the next:
   - a conversation (`npcs`) with `next`
   - a conversation with a `challenge`: a mini-game that has to be won first
   - something found while walking (`finds`) with `reaches`
   - something made from the bag (`recipes`) with `reaches`
   - leaving the world (`exit.reaches` in the next file)

   Writing dialogue:
   - Make each character male or female, note which at the top of the file, and use he or she.
   - Keep sentences short and simple. Don't use em dashes.
   - Use an emoji now and then, at most one in a line.

   Steps say what they take, give and need (`takes`, `gives`, `minLevel`).
4. **World**: `<name>-world.ts`. Puts those together with where the pet arrives, the world's special
   features and its exit.
5. **Register** the story in `story/story-registry.ts` and the world in `worlds/world-registry.ts`.
6. **Get there**: set `exit.leadsTo` on the world before it to the new world's id.

## In the API

Add the story's steps to `Data/Content/Stories/` and register it in `Data/Content/GameCatalog.cs`.
The API decides whether a step can be reached, so ids, amounts and levels have to match the UI's.
No migration is needed.

## New items

Add them to `items/item-catalog.ts` in the UI and `GameCatalog.cs` in the API. The bag belongs to the
player, not to a world, so anything in it can be used in any later story. Items picked up while
walking need `IsCollectable: true` in the API.

## New quirks

Anything only some worlds do, like the meadow's boat trip, is a `WorldFeature` in `world/features/`
that the world lists in `createFeatures`. New kinds of ground go in `WorldTile` and `WORLD_LEGEND`,
and are drawn in `world/world-tiles.ts`.

## Checking it

`worlds/worlds.spec.ts` runs against every registered world. It checks that the map is closed in, the
characters can be reached, everything hidden can be found, and the story can be played to the end.

To play a stage again, turn on developer mode. It asks whether to reset the latest stage the player
has started. Stages go by their order in `story-registry.ts` and `GameCatalog.cs`.

## Not there yet

- Reloading the game puts the player back in the world they were in. But going home and out again
  always leads to `HOME_WORLD`. To get back to a later world, the player goes through the exits on
  the way (the boat stays built).
- The UI and API each have their own copy of the story rules, and nothing checks that they match.

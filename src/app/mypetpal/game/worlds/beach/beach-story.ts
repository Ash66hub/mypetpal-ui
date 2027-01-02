import { defineStory, say } from '../../story/story-types';
import { WorldTile } from '../../world/world-map';

/** How many shells Coral wants. */
const SHELLS = 5;
/**
 * Where the treasure map's X is: straight south of the middle of the three palms, down in the wet
 * sand the tide leaves, which is the only place the shovel digs.
 */
const X_MARKS_THE_SPOT = {
  from: { col: 17, row: 35 },
  to: { col: 19, row: 36 }
};
/** The last tide pool down the rocks, where Sir Pinch has gone. */
const DEEPEST_POOL = { from: { col: 38, row: 29 }, to: { col: 42, row: 32 } };
/** What the lighthouse stairs take, and how strong the climb needs the pet to be. */
const STAIRS_DRIFTWOOD = 15;
const STAIRS_LEVEL = 10;

/** What Skipper says until the Lens turns up. */
const SKIPPER_LENS = say(
  'The **Lens**... where did it go? I remember the storm. I remember running. Then... nothing. Hmm.',
  'The **Driftwood** washes up at the top of the beach when the tide is high. That much I remember!'
);
/** What Kelp says once the map is whole, until it's been dug up. */
const KELP_PROMISE = say(
  "You've got the whole map?! Find a shovel. Dig. And remember. You PROMISED to share."
);

/** What Marina wants the player to get when rebuilding her sandcastle. */
const CASTLE_SCORE = 250;
/** What Dune wants the player to get in the Crab Race before Shelly finishes. */
const RACE_SCORE = 2000;
/** The wet sand the sea leaves along the shore at low tide, where the bottle washes up. */
const TIDE_LINE = { from: { col: 7, row: 35 }, to: { col: 43, row: 36 } };
/** The top of the beach, just above the tide line, where driftwood washes up. */
const HIGH_WATER_LINE = { from: { col: 6, row: 33 }, to: { col: 36, row: 34 } };

/**
 * Stage 2, from story/stage-2-the-beach.md. Built a few beats at a time: new steps only ever go on
 * the end, so saved progress stays valid.
 *
 * Coral, Marina and Pebble are she. Pepper, Skipper, Dune and Kelp are he.
 */
export const BEACH_STORY = defineStory({
  id: 'beach',
  title: 'Stage 2: The Beach',

  steps: [
    { id: 'NotStarted' },
    { id: 'MetPepper' },
    { id: 'CollectingShells' },
    {
      id: 'ShellsReturned',
      takes: [{ itemId: 'seashell', quantity: SHELLS }],
      gives: [{ itemId: 'tide-chart', quantity: 1 }]
    },
    { id: 'HeardTale' },
    { id: 'HasKey', gives: [{ itemId: 'lighthouse-key', quantity: 1 }] },
    { id: 'HasBottle', gives: [{ itemId: 'message-bottle', quantity: 1 }] },
    {
      id: 'ReadLetter',
      takes: [{ itemId: 'message-bottle', quantity: 1 }],
      gives: [{ itemId: 'map-piece', quantity: 1 }]
    },
    { id: 'HasPiece2', gives: [{ itemId: 'map-piece', quantity: 1 }] },
    { id: 'HasPiece3', gives: [{ itemId: 'map-piece', quantity: 1 }] },
    {
      id: 'HasTreasureMap',
      takes: [{ itemId: 'map-piece', quantity: 3 }],
      gives: [{ itemId: 'treasure-map', quantity: 1 }]
    },
    { id: 'SearchingForPinch' },
    { id: 'FoundPinch' },
    { id: 'HasShovel', gives: [{ itemId: 'shovel', quantity: 1 }] },
    { id: 'HasLens', gives: [{ itemId: 'lighthouse-lens', quantity: 1 }] },
    { id: 'LensReturned', takes: [{ itemId: 'lighthouse-lens', quantity: 1 }] },
    {
      id: 'LighthouseRepaired',
      takes: [{ itemId: 'driftwood', quantity: STAIRS_DRIFTWOOD }],
      minLevel: STAIRS_LEVEL
    },
    // Reached by going in through the lighthouse door (see beach-world.ts)
    { id: 'LighthouseLit' },
    // Reached by sailing away on the ferry, the beach's exit
    { id: 'Departed' }
  ],

  recipes: [
    {
      reaches: 'LighthouseRepaired',
      shownWith: 'lighthouse-key',
      label: 'Repair Lighthouse',
      busyLabel: 'Repairing...',
      toast: 'Lighthouse repaired! Cross the sand bar at low tide to light it.',
      icon: '🔨'
    },
    {
      reaches: 'HasTreasureMap',
      shownWith: 'map-piece',
      label: 'Piece Together Map',
      busyLabel: 'Piecing...',
      toast: 'Treasure Map pieced together! X marks the spot.',
      icon: '🗺️'
    }
  ],

  finds: [
    {
      reaches: 'HasLens',
      toast: 'Dug up the Lighthouse Lens! Added to Bag.',
      icon: '🔍',
      tile: WorldTile.WetSand,
      area: X_MARKS_THE_SPOT,
      using: 'shovel',
      tide: 'low',
      from: 'HasShovel',
      until: 'HasLens',
      chance: 0.35,
      guaranteedBy: 3
    },
    {
      reaches: 'FoundPinch',
      toast: 'Found Sir Pinch!',
      icon: '🦀',
      tile: WorldTile.TidePool,
      area: DEEPEST_POOL,
      tide: 'low',
      from: 'SearchingForPinch',
      until: 'FoundPinch',
      chance: 0.15,
      guaranteedBy: 8
    },
    {
      reaches: 'HasBottle',
      toast: 'Found a Message in a Bottle! Added to Bag.',
      icon: '🍾',
      tile: WorldTile.WetSand,
      area: TIDE_LINE,
      tide: 'low',
      from: 'HasKey',
      until: 'HasBottle',
      chance: 0.1,
      guaranteedBy: 14
    },
    {
      itemId: 'seashell',
      tile: WorldTile.TidePool,
      tide: 'low',
      from: 'CollectingShells',
      until: 'ShellsReturned',
      enough: SHELLS,
      // About 8 tiles a shell, so 5 usually takes more than one low tide
      chance: 0.1,
      guaranteedBy: 12,
      // So it pays to look round the pools rather than pace up and down in one
      restMs: 30_000
    },
    {
      itemId: 'driftwood',
      tile: WorldTile.Sand,
      area: HIGH_WATER_LINE,
      // From the start, so there's some put by for the lighthouse
      tide: 'high',
      chance: 0.12,
      guaranteedBy: 12,
      restMs: 45_000
    },
    {
      // Digging anywhere else in the wet sand turns up the odd shell
      itemId: 'seashell',
      tile: WorldTile.WetSand,
      using: 'shovel',
      tide: 'low',
      from: 'HasShovel',
      chance: 0.04,
      guaranteedBy: 40,
      restMs: 60_000
    }
  ],

  npcs: {
    pepper: {
      at: {
        NotStarted: {
          ...say(
            'SURPRISE! 🎉 I hid under the boat seat the whole way!',
            "I couldn't let you see the Beach without me. Just look at all this sand!",
            'We should say hi to the locals. That lifeguard over there looks like she knows everything.'
          ),
          next: 'MetPepper'
        },
        MetPepper: say(
          "Go talk to the lifeguard! I'm going to stare at the ocean for a while. It's way bigger than the river."
        ),
        CollectingShells: say(
          "Shells? I saw some in the tide pools on the east rocks. But only when the water's out!"
        ),
        ShellsReturned: say(
          "Skipper? He's the old pup outside the shack on the boardwalk. He tells the BEST stories. Apparently."
        ),
        HeardTale: say(
          "Dune's the surfer down by the waves. He says duuude a lot. Like, a LOT. 🏄"
        ),
        HasKey: say(
          "Dune said stuff washes up at low tide? Ooh, let's go look along the water's edge!"
        ),
        HasBottle: {
          cues: [
            {
              say: "A bottle! With a letter! That's the most adventurous thing ever!"
            },
            { toast: 'Message in a Bottle handed over to Pepper' },
            {
              say: "*Reading:* 'Dear whoever finds this. Is **Pepper** with you?? He vanished right after the boat left!'"
            },
            {
              say: "'Also **Mochi** says he still owes her three acorns. Love, **Biscuit**.'"
            },
            { say: '...Oh no. 😅 I did promise her those acorns.' },
            {
              say: "Wait, there's something else in here. It's a torn scrap of **map**! Look, there's half an X!"
            },
            { toast: 'Received Map Piece (1/3)! Added to Bag.' },
            {
              say: 'I bet **Kelp** knows about this. He talks about treasure ALL day. He lurks behind the snack shack.'
            }
          ],
          next: 'ReadLetter'
        },
        ReadLetter: say(
          "Three acorns... Mochi's never going to let this go. Go find **Kelp** behind the snack shack!"
        ),
        HasPiece2: say(
          "Marina's castle is over by the east rocks. She's a bit... dramatic. Good luck! 😬"
        ),
        HasPiece3: say(
          'All three pieces! Open your **Bag** and put them together!'
        ),
        HasTreasureMap: say(
          'A real treasure map! 🗺️ We need a **shovel**, though.',
          'Pebble is always digging around the tide pools. Ask her!'
        ),
        SearchingForPinch: say(
          'A hermit crab in a little pink shell? Let me know if you see him. 🦀',
          'Pebble said he likes the deepest pool. The last one, right down the rocks.'
        ),
        FoundPinch: say('You found him! Quick, take him back to Pebble!'),
        HasShovel: say(
          "Three palms in a row... they're in the middle of the beach. Go straight south from the middle one, down to the wet sand!",
          'Wait for the tide to go out, then take the **Shovel** out of your **Bag** and dig. ⛏️'
        ),
        HasLens: say(
          "A big glass **Lens**? That's what Skipper lost! Take it to him!"
        ),
        LensReturned: say(
          'Some **Driftwood**, and then the lighthouse? We can do this! 🌊'
        ),
        LighthouseRepaired: say(
          'The stairs are fixed! Now cross the **sand bar** at **low tide** and go in the lighthouse door!'
        ),
        LighthouseLit: say(
          "I'm going to sail the boat back home. I owe Mochi three acorns!",
          'Go see **Misty Isle** for both of us. Send a bottle! 🍾'
        ),
        Departed: say(
          "I'm going to sail the boat back home. I owe Mochi three acorns!",
          'Go see **Misty Isle** for both of us. Send a bottle! 🍾'
        )
      },
      after: say(
        "I'm going to stare at the ocean for a while. It's way bigger than the river. 🌊"
      )
    },

    coral: {
      before: say(
        '*Tweeet!* 🛟 Welcome to the beach! Rule number one: always watch the tide!'
      ),
      at: {
        MetPepper: {
          ...say(
            '*Tweeet!* New pets on my beach! Hi hi hi! 🛟',
            'Okay, listen up. This beach has **tides**. The water goes out, then it comes back in. Over and over!',
            "When the tide is low, you can explore the **tide pools** on the east rocks. When it's high, stay out of there!",
            `Here's a little test. Bring me **${SHELLS} Seashells** from the tide pools. Go at low tide!`
          ),
          next: 'CollectingShells'
        },
        CollectingShells: {
          cues: [
            {
              say: `That makes ${SHELLS}! Perfect! You follow the rules. I like you! 😄`
            },
            { toast: `${SHELLS} Seashells handed over to Coral` },
            {
              say: "You've earned this. It's my spare **Tide Chart**. It tells you when the tide is about to turn."
            },
            { toast: 'Received Tide Chart! Added to Bag.' },
            {
              say: "Oh, and someone should really meet **Skipper**. He's the old pup in the shack by the boardwalk. He's been SO sad lately."
            }
          ],
          waiting: say(
            'How many **Seashells** so far? Remember, the tide pools only open at **low tide**! *Tweet!*'
          ),
          next: 'ShellsReturned'
        },
        LighthouseLit: say(
          "The ferry's in! Everyone stand behind the line! *Tweeeet!*"
        ),
        Departed: say(
          "The ferry's in! Everyone stand behind the line! *Tweeeet!*"
        )
      },
      after: say(
        'Check your **Tide Chart** before you go out on the rocks! Safety first! *Tweet!*'
      )
    },

    skipper: {
      before: say(
        'Eh? A visitor? Back in my day, that lighthouse shone every night...',
        'Where was I going with this?'
      ),
      at: {
        ShellsReturned: {
          ...say(
            'Eh? Coral sent you? Sit down, sit down. Let me tell you a story.',
            'See that old **Lighthouse** out on the point? I was its keeper for forty summers. Every night it shone bright.',
            'Then came the **Big Storm**. The wind howled! The waves crashed! And the light went out.',
            "See that island way out to sea, in the mist? That's **Misty Isle**. No light means no **ferry** from there. 🏝️",
            "The captain won't sail in the dark.",
            "To fix it, I'd need my **Lighthouse Key**, the big glass **Lens**, and plenty of **Driftwood** for the broken stairs.",
            "The key... I lent it to **Dune**, I think. Or did he lend it to me? Ask him. He's out by the waves."
          ),
          next: 'HeardTale'
        },
        HeardTale: SKIPPER_LENS,
        HasKey: SKIPPER_LENS,
        HasBottle: SKIPPER_LENS,
        ReadLetter: SKIPPER_LENS,
        HasPiece2: SKIPPER_LENS,
        HasPiece3: SKIPPER_LENS,
        HasTreasureMap: SKIPPER_LENS,
        SearchingForPinch: SKIPPER_LENS,
        FoundPinch: SKIPPER_LENS,
        HasShovel: SKIPPER_LENS,
        HasLens: {
          cues: [
            {
              say: 'Is that... my **Lens**?! Where in the world did you find it?'
            },
            {
              say: 'Down by the water, south of the three palms? With a map? ...Oh. OH. That was ME!'
            },
            {
              say: "The night of the Big Storm, I buried it to keep it safe. I drew a map so I wouldn't forget. Then the wind tore the map to bits!"
            },
            { say: 'And then I forgot anyway. Ha! 😂' },
            { toast: 'Lighthouse Lens handed over to Skipper' },
            {
              say: "Now, the stairs inside are broken. You'll need some **Driftwood** to fix them. It washes up at the top of the beach at **high tide**."
            },
            {
              say: `And that climb is steep. Get a bit stronger first. **Level ${STAIRS_LEVEL}** should do it.`
            },
            {
              say: "When you're ready, open your **Bag** and repair it. Then cross the **sand bar** at **low tide** and light her up!"
            }
          ],
          next: 'LensReturned'
        },
        LighthouseRepaired: say(
          'Fixed, you say? Then up you go! Cross the **sand bar** at **low tide**, and light her up!'
        ),
        LighthouseLit: say(
          'Look at her shine! Just like the old days. Thank you, young pup. 🥲',
          "The ferry's at the pier. Off you go!"
        ),
        Departed: say(
          'Look at her shine! Just like the old days. Thank you, young pup. 🥲',
          "The ferry's at the pier. Off you go!"
        )
      },
      after: say(
        "Forty summers I kept that light. Now it's your turn, young pup.",
        '**Driftwood** at high tide, **sand bar** at low tide!'
      )
    },

    dune: {
      before: say(
        'Duuude. The waves are gnarly today. 🏄',
        'The tide brings in all kinds of stuff. Driftwood, mostly.'
      ),
      at: {
        HeardTale: {
          ...say(
            'The **Lighthouse Key**? Oh yeah, Skipper gave it to me to hold. Like, three summers ago. Duuude.',
            "Actually, my friend **Shelly the crab**'s been super bored lately with no real competition. She's been sulking by the tide pools all week. 🦀",
            `Tell you what: give her some real competition in a **Crab Race**. Hit **${RACE_SCORE} points** before she crosses the line and the key's all yours!`
          ),
          challenge: {
            minigame: 'crab-race',
            targetScore: RACE_SCORE,
            reaches: 'HasKey',
            won: {
              cues: [
                { say: 'Whoa! You beat Shelly! Nobody beats Shelly! 🤙' },
                {
                  say: "A deal's a deal. Here's the **Lighthouse Key**. Tell Skipper I said hi. And sorry. Mostly hi."
                },
                { toast: 'Received Lighthouse Key! Added to Bag.' },
                {
                  say: "Hey, the tide line's been dropping weird stuff lately. Bottles and junk. Keep an eye out when it's low."
                }
              ]
            },
            lost: say(
              "Shelly wins again! Don't sweat it, dude. Talk to me when you want a rematch."
            )
          }
        },
        LighthouseLit: say(
          "Duuude. You lit the lighthouse. Shelly's impressed. I think. 🦀"
        ),
        Departed: say(
          "Duuude. You lit the lighthouse. Shelly's impressed. I think. 🦀"
        )
      },
      after: say(
        "Shelly's still sulking. Crabs, man. 🦀",
        'Grab some **Driftwood** at the top of the beach when the tide is high, if you need it.'
      )
    },

    kelp: {
      before: say(
        "*Psst.* Don't look at me. Keep walking. I'm not here.",
        "I'm definitely not looking for treasure."
      ),
      at: {
        ReadLetter: {
          cues: [
            { say: '*Psst!* Over here. Quick! Did anyone follow you?' },
            {
              say: '...Is that a **Map Piece**?! Let me see. Yes. YES. It matches mine!'
            },
            {
              say: "I've had this piece for years. I KNEW there was pirate gold on this beach. 💰"
            },
            {
              say: "Okay. I'll give you my piece. But you promise to share the gold. Promise? Good."
            },
            { toast: 'Received Map Piece (2/3)! Added to Bag.' },
            {
              say: "The last piece is buried somewhere special. Right under **Marina's** sandcastle. She built it on top and she won't let anyone near it."
            }
          ],
          next: 'HasPiece2'
        },
        HasPiece2: say(
          'Got the last piece yet? Shh! Not so loud. The gulls are listening.'
        ),
        HasPiece3: say(
          'Got the last piece yet? Shh! Not so loud. The gulls are listening.'
        ),
        HasTreasureMap: KELP_PROMISE,
        SearchingForPinch: KELP_PROMISE,
        FoundPinch: KELP_PROMISE,
        HasShovel: KELP_PROMISE,
        LighthouseLit: say(
          "Misty Isle... I bet THAT'S where the real gold is. *Psst.* Take notes for me."
        ),
        Departed: say(
          "Misty Isle... I bet THAT'S where the real gold is. *Psst.* Take notes for me."
        )
      },
      after: say(
        'A **lens**?! Not gold?! Not even ONE coin?!',
        "...It is very shiny, though. Fine. I'll allow it."
      )
    },

    marina: {
      before: say(
        "Careful! One wrong step near my sandcastle and it's RUINED.",
        'Admire it from over there.'
      ),
      at: {
        HasPiece2: {
          ...say(
            'A map piece? Under MY castle? Absolutely not. This is a masterpiece.',
            "...Fine. But digging it out will ruin everything. You'll have to help me **rebuild it**. Right now. Before the tide comes in!",
            `Pour my sand nice and neat. Get **${CASTLE_SCORE} points**. Don't you DARE make it wonky. 🏰`
          ),
          challenge: {
            minigame: 'sandcastle-stack',
            targetScore: CASTLE_SCORE,
            reaches: 'HasPiece3',
            won: {
              cues: [
                {
                  say: "Oh. Oh my. It's even better than before! You have the eye of an artist! 😭"
                },
                {
                  say: 'Here. I dug this soggy old scrap out of the base. Take it. Now shoo, I need to admire my work.'
                },
                { toast: 'Received Map Piece (3/3)! Added to Bag.' }
              ]
            },
            lost: say(
              "WONKY! It's all wonky! Talk to me when you're ready to try again. Properly this time."
            )
          }
        },
        LighthouseLit: say(
          'The light makes my castle glow. You may tell everyone. From a distance.'
        ),
        Departed: say(
          'The light makes my castle glow. You may tell everyone. From a distance.'
        )
      },
      after: say(
        "Isn't it gorgeous? Tell everyone. Actually, don't. They'll want to touch it."
      )
    },

    pebble: {
      before: say("Oh... um... hi... I'm just... looking at shells..."),
      at: {
        HasTreasureMap: {
          ...say(
            "Oh... um... you need my **shovel**? I... I'd like to help...",
            "But I can't think about anything else right now. My friend **Sir Pinch** is missing... 🥺",
            "He's a hermit crab. He lives in a little pink shell. He went exploring in the **tide pools** and didn't come back...",
            'He likes the deepest pool... the last one, right down the rocks. Could you... maybe... look for him? When the tide is low?'
          ),
          next: 'SearchingForPinch'
        },
        SearchingForPinch: say(
          'Any sign of **Sir Pinch**...? He likes hiding under the seaweed... in the last pool... at **low tide**...'
        ),
        FoundPinch: {
          cues: [
            { say: 'SIR PINCH! You found him! Oh, you silly crab... 🦀' },
            {
              say: 'Thank you... thank you so much... Here. You can borrow my **Shovel**.'
            },
            { toast: 'Received Shovel! Added to Bag.' },
            {
              say: 'It only digs in the dark wet sand... by the water... when the tide is out...'
            },
            {
              say: 'Take it out of your **Bag** there... and walk around... it finds things...'
            }
          ],
          next: 'HasShovel'
        },
        LighthouseLit: say(
          'Sir Pinch and I will watch the light every night... Goodbye...'
        ),
        Departed: say(
          'Sir Pinch and I will watch the light every night... Goodbye...'
        )
      },
      after: say(
        "Sir Pinch says hi... well, he waved a claw... I think that's hi..."
      )
    }
  }
});

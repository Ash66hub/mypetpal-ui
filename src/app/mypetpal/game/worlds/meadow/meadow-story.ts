import { WorldTile } from '../../world/world-map';
import { defineStory, say } from '../../story/story-types';

/** What the boat takes to build. The API has the same rules (Stories/MeadowStory.cs). */
const BOAT_WOOD = 10;
const BOAT_LEVEL = 5;
/** How long Clover wants the player to resist the junk. */
const TREAT_SCORE = 2500;

const BISCUIT_HIDING = say(
  'Uh, hi! Just enjoying the meadow! Totally not hiding from anyone... 👀 I tripped over some **wood** in the bushes earlier. Watch your paws!'
);

/**
 * Stage 1, from story/stage-1-the-meadow.md. The "bushes" are the meadow's tall grass.
 *
 * Mochi, Biscuit and Clover are she. Pepper and Bramble are he.
 */
export const MEADOW_STORY = defineStory({
  id: 'meadow',
  title: 'Stage 1: The Meadow',

  steps: [
    { id: 'NotStarted' },
    { id: 'SearchingForRing' },
    { id: 'HasRing', gives: [{ itemId: 'ring', quantity: 1 }] },
    { id: 'RingReturned', takes: [{ itemId: 'ring', quantity: 1 }] },
    { id: 'HasMap', gives: [{ itemId: 'borrowed-map', quantity: 1 }] },
    { id: 'MapDelivered', takes: [{ itemId: 'borrowed-map', quantity: 1 }] },
    { id: 'NeedsTreat' },
    { id: 'HasTreat', gives: [{ itemId: 'special-treat', quantity: 1 }] },
    {
      id: 'HasManual',
      takes: [{ itemId: 'special-treat', quantity: 1 }],
      gives: [{ itemId: 'boat-manual', quantity: 1 }]
    },
    {
      id: 'BoatBuilt',
      takes: [{ itemId: 'wood', quantity: BOAT_WOOD }],
      gives: [{ itemId: 'boat', quantity: 1 }],
      minLevel: BOAT_LEVEL
    },
    { id: 'Crossed' }
  ],

  finds: [
    {
      reaches: 'HasRing',
      toast: 'Found Ring! Added to Bag.',
      icon: '💍',
      tile: WorldTile.TallGrass,
      // The patch Mochi is in
      area: { from: { col: 8, row: 23 }, to: { col: 15, row: 26 } },
      from: 'SearchingForRing',
      until: 'HasRing',
      chance: 0.06,
      guaranteedBy: 25,
      restMs: 20_000
    },
    {
      itemId: 'wood',
      tile: WorldTile.TallGrass,
      chance: 0.12,
      guaranteedBy: 14,
      // Long enough that it pays to explore rather than pace up and down
      restMs: 45_000
    }
  ],

  recipes: [
    {
      reaches: 'BoatBuilt',
      shownWith: 'boat-manual',
      label: 'Build Boat',
      busyLabel: 'Building...',
      toast: 'Boat built! Head to the river to cross.',
      icon: '🛶'
    }
  ],

  npcs: {
    mochi: {
      at: {
        NotStarted: {
          ...say(
            "I HATE Biscuit. She lost my ring in the bushes and I can't find it 😢",
            "Could you,, please.. help meee?? I can't see through all these tears 😭"
          ),
          next: 'SearchingForRing',
          // Finding her in the bushes is part of the fun
          isUnmarked: true
        },
        SearchingForRing: say(
          'Did you find anything yet?? No?? .. *sobbing sounds*'
        ),
        HasRing: {
          cues: [
            { say: 'Oh YOU FOUND IT!! Thank you soo much!! 🥹' },
            {
              say: "Hmph, I guess I'll forgive Biscuit... maybe. Go tell her she's off the hook!"
            },
            { toast: 'Ring handed over to Mochi' }
          ],
          next: 'RingReturned'
        }
      },
      after: say(
        "My precious ring is safe and shiny again! You're the best! 💍"
      )
    },

    biscuit: {
      at: {
        // A hint about Mochi, until the player has found her
        NotStarted: say(
          'Uh, hi! Just enjoying the meadow! Totally not hiding from anyone...',
          'Did you hear .... someone crying? 👀',
          'Oh, and I tripped over some **wood** in the bushes earlier. Watch your paws!'
        ),
        SearchingForRing: BISCUIT_HIDING,
        HasRing: BISCUIT_HIDING,
        RingReturned: {
          cues: [
            {
              say: "Hey, you! You found Mochi's ring for her! Thanks a million! I was way too scared to go back."
            },
            {
              say: 'Oh no, I forgot something else! This **Map** belongs to **Pepper**. I borrowed it and he needs it back!'
            },
            {
              say: 'Could you take it to him? My paws are still shaking! 🙏'
            },
            { toast: 'Received Map! Added to Bag.' }
          ],
          next: 'HasMap'
        },
        HasMap: say(
          "Did you give the **Map** I borrowed to **Pepper** yet? He's probably staring at the river again!"
        )
      },
      after: say(
        "Phew, everything's finally sorted out! 😅 Don't forget to look for **wood** in the bushes!"
      )
    },

    pepper: {
      before: say(
        "I wonder what's across that river. I stare at it every day!"
      ),
      at: {
        HasMap: {
          cues: [
            {
              say: 'Oh! My **Map** that Biscuit stole from me! She sent you? Awesome, thanks!'
            },
            { toast: 'Map handed over to Pepper' },
            {
              say: 'Hey, want to hear a secret? This map shows a huge, sunny **Beach** across the river! Golden sand! Cool shells! 🏝️'
            },
            {
              say: "You'll need a boat to cross. There's **wood** in the bushes. And **Bramble** has an old **Boat Manual**!"
            },
            {
              say: "Maybe ask him about it? He's always sleeping by the fence... so that's where I'd look for him if I were you."
            }
          ],
          next: 'MapDelivered'
        }
      },
      after: say(
        'A sunny Beach right across the river... Talk to **Bramble** about that **Boat Manual**!'
      )
    },

    bramble: {
      before: say("Hmph. No snacks? Then leave me alone. I'm busy napping. 😒"),
      at: {
        MapDelivered: {
          ...say(
            "A **Boat Manual**...? Yeah, I've got one... Why? Plans to cross the river?",
            "Hmph... I'm not digging it out for free. I'm starving!!!",
            "Do something .. Go see **Clover**. Bring me one of her **Special Treats**. Then we'll talk... maybe."
          ),
          next: 'NeedsTreat'
        },
        NeedsTreat: say(
          'No **Special Treat**, no **Boat Manual**. Go bother **Clover**!'
        ),
        HasTreat: {
          cues: [
            {
              say: '*Sniff, sniff*... Is that a **Special Treat**?! Give it here!'
            },
            { toast: 'Special Treat handed over to Bramble' },
            {
              say: "*Munch, munch*... Mmm, that's the good stuff. 😋 Alright, a deal's a deal. Here's the **Boat Manual**."
            },
            {
              say: 'Get enough **wood** and get stronger. Then open your **Bag** and build it. Try not to sink!'
            },
            { toast: 'Received Boat Manual! Added to Bag.' }
          ],
          next: 'HasManual'
        }
      },
      after: say('That treat was amazing. Now go away ... build your boat!')
    },

    clover: {
      before: say(
        'What a lovely day! ☀️ Do you need **wood**? I always see some in the bushes!'
      ),
      at: {
        NeedsTreat: {
          ...say(
            "Oh! I've heard about you - You're the brave little explorer! You want to see the **Beach**!",
            'And you need a **Treat** to bribe **Bramble** for the boat blueprint??',
            'But not so fast! 😏',
            `Let me see if you have any self control. Stay away from the junk until you get **${TREAT_SCORE} points**!`
          ),
          challenge: {
            minigame: 'avoid-the-junk',
            targetScore: TREAT_SCORE,
            reaches: 'HasTreat',
            won: {
              cues: [
                { say: 'Wow! You stayed away from all that junk! 👏' },
                {
                  say: "Here's my famous **Special Treat** for **Bramble**. He's a big softie after a snack... hope he gives you something in return!"
                },
                { toast: 'Received Special Treat! Added to Bag.' },
                {
                  say: "You'll need plenty of **wood** for your boat too. Check the bushes!"
                }
              ]
            },
            lost: say(
              'Aww, the junk won this time (I knew it)!',
              'Talk to me to try again.'
            )
          }
        }
      },
      after: say(
        "Good luck on your adventure to the **Beach**! 👋 Don't forget to check the bushes for **wood**!"
      )
    }
  }
});

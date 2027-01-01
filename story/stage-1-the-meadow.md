# Stage 1: The Meadow — Full Storyline

## Overview

* **Setting:** A peaceful outdoor meadow with bushes, dirt pathways, and a river crossing blocking the exit.
* **Goal:** Help the meadow pets, uncover the rumor of the **Beach** across the river, obtain the **Boat Manual**, gather **Wood** from the bushes, and build a boat to cross into Stage 2.
* **Player:** Silent protagonist (no player dialogue).
* **Progression Variables:** Required Wood count (`[X]`) and required Player Level (`[Y]`) are to be set by the game implementation.

---

## Bag Items & Toasts Reference

* **Ring** — Found in bushes near Character 1.
  * *Pickup Toast:* `"Found Ring! Added to Bag."`
  * *Handoff Toast:* `"Ring handed over to Character 1"`
* **Borrowed Map** — Given by Biscuit.
  * *Receive Toast:* `"Received Borrowed Map! Added to Bag."`
  * *Handoff Toast:* `"Borrowed Map handed over to Character 3"`
* **Special Treat** — Given by Character 5.
  * *Receive Toast:* `"Received Special Treat! Added to Bag."`
  * *Handoff Toast:* `"Special Treat handed over to Character 4"`
* **Boat Manual** — Given by Character 4.
  * *Receive Toast:* `"Received Boat Manual! Added to Bag."`
* **Wood** — Found randomly while walking in meadow bushes.
  * *Pickup Toast:* `"Found Wood! Added to Bag."`
* **Boat** — Built from the Bag menu once requirements are met.
  * *Build Toast:* `"Boat built! Head to the river to cross."`

---

## Default Dialogues (Before Each Character's Beat)

*All characters use these casual lines until the story reaches their beat. Some casually hint at finding Wood in the bushes.*

* **Biscuit** *(Energetic / Guilty)*:

  > "Uh, hi! Just enjoying the meadow! Totally not hiding from anyone... By the way, I tripped over some **wood** in the bushes earlier. Watch your paws!"
* **Character 3** *(Curious / Adventurous)*:

  > "Have you ever wondered what's across that river? I stare at it every day!"
* **Character 4** *(Grumpy / Stubborn)*:

  > "Hmph. Unless you have snacks, leave me alone. I'm busy napping."
* **Character 5** *(Cheerful / Helpful)*:

  > "What a lovely day! If you're ever looking for **wood**, I always see stray pieces tangled up in the bushes around here!"

---

## Story Beats & Dialogue Script

### Beat 1: The Lost Ring (Search)

* **Active Character:** **Character 1** *(Dramatic / Cranky)*
* **Trigger:** Player talks to Character 1 to start Stage 1.

**1. Quest Start (Character 1):**

> "I hate Biscuit. She lost my ring in the bushes and I can't find it :'(" "Could you,, please.. help meee?? I can't even see clearly with all the tears in my eyes"

**2. Waiting State (Talking to Character 1 before finding the Ring):**

> "Did you find anything yet?? No?? .. *sobbing sounds*"

**3. Action:**

* Player walks through the bushes near Character 1 and discovers the **Ring**.
* *Toast:* `"Found Ring! Added to Bag."`

**4. Quest Complete (Talking to Character 1 with the Ring):**

> "Oh YOU FOUND IT!! Thank you soo much!!" "Hmph, I guess I'll forgive Biscuit... maybe. Go tell her she's off the hook!"

* *Toast:* `"Ring handed over to Character 1"`
* *Unlocks:* **Beat 2 (Biscuit)**

**5. Post-Quest Idle (Character 1):**

> "My precious ring is safe and shiny again! You're the best!"

---

### Beat 2: Biscuit's Relief (Delivery)

* **Active Character:** **Biscuit** *(Energetic / Guilty)*
* **Trigger:** Player talks to Biscuit after returning the ring.

**1. Quest Start (Biscuit):**

> "Hey, you! I heard you helped Character 1 with the ring. Thanks a million! I was way too scared to go back over there." "Actually, I got so panicked about the ring that I forgot to return this **Borrowed Map** to **Character 3**!" "Could you drop it off for me? My paws are still shaking!"

* *Toast:* `"Received Borrowed Map! Added to Bag."`
* *Unlocks:* **Beat 3 (Character 3)**

**2. Waiting State (Talking to Biscuit before delivering the Map):**

> "Did you give the **Borrowed Map** to **Character 3** yet? They're probably staring at the river again!"

**3. Post-Quest Idle (Biscuit — after Beat 3 starts):**

> "Phew, everything's finally sorted out! If you're exploring, don't forget you can find **wood** in the bushes!"

---

### Beat 3: Rumors of the Beach (Discovery)

* **Active Character:** **Character 3** *(Curious / Adventurous)*
* **Trigger:** Player talks to Character 3 while carrying the **Borrowed Map**.

**1. Quest Complete & Story Reveal (Character 3):**

> "Oh! My **Borrowed Map**! Biscuit sent you? Awesome, thanks!"

* *Toast:* `"Borrowed Map handed over to Character 3"`

> "Hey, want to hear a secret? According to this map, there's a huge, sunny **Beach** right across the river! Golden sand, cool shells, totally different from this meadow!" "If you want to cross, you'll need a boat. You can find **wood** in the bushes around here, and I heard **Character 4** has an old **Boat Manual**!" "Go ask **Character 4** about it—just... good luck getting them to share it."

* *Unlocks:* **Beat 4 (Character 4)**

**2. Post-Quest Idle (Character 3):**

> "A sunny Beach right across the river... Talk to **Character 4** about that **Boat Manual**!"

---

### Beat 4: The Stubborn Keeper (Trade)

* **Active Character:** **Character 4** *(Grumpy / Stubborn)*
* **Trigger:** Player talks to Character 4 after speaking with Character 3.

**1. Quest Start (Character 4):**

> "A **Boat Manual**? Yeah, I've got one. Why? Planning to sail across the river?" "Hmph. I'm not digging it out for free. I'm starving!" "Go see **Character 5** and bring me one of their **Special Treats**. Then—and only then—we'll talk."

* *Unlocks:* **Beat 5 (Character 5)**

**2. Waiting State (Talking to Character 4 without the Special Treat):**

> "No **Special Treat**, no **Boat Manual**. Go ask **Character 5**!"

---

### Beat 5: The Favor & The Boat Manual (Handoff)

* **Active Characters:** **Character 5** *(Cheerful / Helpful)* → **Character 4** *(Grumpy / Stubborn)*
* **Trigger:** Player talks to Character 5 after Beat 4 starts.

**1. Receiving the Treat (Character 5):**

> "Oh! You're the brave little explorer trying to cross the river to the **Beach**!" "Of course you can have a **Special Treat** for **Character 4**—they're always a big softie once they've had a snack." "Here you go! Oh, and make sure you've gathered plenty of **wood** from the bushes before you try to build your boat!"

* *Toast:* `"Received Special Treat! Added to Bag."`

**2. Post-Quest Idle (Character 5):**

> "Good luck on your adventure to the **Beach**! Don't forget to check the bushes for **wood**!"

**3. Returning to Character 4 (with the Special Treat):**

> "*Sniff, sniff*... Is that a **Special Treat**?! Give it here!"

* *Toast:* `"Special Treat handed over to Character 4"`

> "*Munch, munch*... Mmm, that's the good stuff. Alright, a deal's a deal. Here's the **Boat Manual**." "Once you've got enough **wood** and you're strong enough, open your **Bag** and build it. Try not to sink!"

* *Toast:* `"Received Boat Manual! Added to Bag."`
* *Unlocks:* **Finale (Boat Building)**

**4. Post-Quest Idle (Character 4):**

> "That treat was amazing. Now go build your boat and see what's across that river!"

---

## Finale: Building the Boat & Crossing the River

1. **Requirements Check:**
   * **Boat Manual** is in the Bag.
   * Player has collected `[X]` **Wood** from the meadow bushes.
   * Player has reached **Level `[Y]`**.
2. **Building the Boat:**
   * Player opens the **Bag** tab and clicks **"Build Boat"** next to the **Boat Manual**.
   * *Toast:* `"Boat built! Head to the river to cross."`
3. **River Crossing:**
   * Player walks to the river crossing at the end of the meadow path.
   * The character automatically hops into the boat and sails across the river.
4. **End of Stage 1** → Player arrives at **Stage 2: The Beach**.
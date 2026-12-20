# Astralith Armour · Myths & Magic 1.0.23

This build follows 1.0.22, including its Awakened Azsilva changes. It does not enable or bundle the experimental 1.0.21 expedition system. Install the paired behaviour and resource packs together. No MineScape or Cauldron update is required by this patch.

## Existing worlds

| Piece | Preserved ID | Protection | Durability |
| --- | --- | ---: | ---: |
| Helmet | `mm:meteor_helmet` | 3 | 485 |
| Chestplate | `mm:meteor_chestplate` | 8 | 561 |
| Leggings | `mm:meteor_leggings` | 6 | 565 |
| Boots | `mm:meteor_boots` | 3 | 465 |

The same item definitions, equipment slots, pack UUIDs and texture paths now supply Astralith names and art. The add-on never replaces stored or worn items. Anvil names still take precedence. Enchantability remains 12. Repairs use Meteor Ingots or the matching piece. Trims, crafting, smelting and normal enchantment behaviour are unchanged. The former fall attack, fall protection, accelerated descent and extra durability loss are gone. Cleanup on world load and player spawn clears only the two former drop tags and three airtime or height properties when present.

The old armour trail asset is also used by meteor showers, so it remains available to them. The optional advancement integration remains disabled in this build. If enabled separately, the former Terminal Velocity ID now tracks catching at least five enemies at collapse. Existing advancement credit is retained.

## Gravity Well

A confirmed melee hit or a player-attributed projectile hit with positive damage rolls once. The melee path pairs actual contact with the matching damage event in the same tick, since some spells report melee damage. The ranged path checks the projectile owner and deduplicates piercing hits. The chance is 5% per equipped piece. A successful roll starts a 200-tick cooldown and fixes the centre and piece count. Changing gear cannot change either. Cooldowns survive travel and brief reconnects within a running script session. Reloading the script resets transient state.

One six-block query selects candidates at activation. Each unique, living hostile remaining inside the field contributes to the damage count, including eligible bosses. Late arrivals are excluded. Leaving the sphere, becoming friendly, dying, unloading or changing dimensions removes a target. The owner's departure or dimension change cancels the field. A shared timer exists only while fields are active. Bounded impulses run every two ticks and leave collision handling to Bedrock. Short Slowness II applications expire within four ticks of cancellation and never strip another source's effect.

After 40 ticks each surviving target takes its live maximum HP multiplied by 1.5% per starting piece per captured enemy, counting at most five. All eligible targets take damage, including those beyond the fifth. Bosses take one third and receive neither pull nor slow. Boss checks follow Oathcaller, the Mob Far Scaling boss tag, boss and miniboss families, and the existing Sacred Statue and Guardian Myth mini-bosses. Creatures with gravity immunity retain their movement immunity.

Mob Far Scaling applies Health Boost, so the script reads the health component's effective maximum at collapse. A four-piece well catching five 500 HP enemies requests 150 damage each before external modifiers. A boss with the same maximum receives a request for 50. One attributed magic damage event per target follows the Wrathkindle pattern. Existing MineScape listeners handle modifiers and credit. The armour grants no XP itself. Magic, periodic damage, companion attacks and secondary overrides cannot trigger another well. Performance mode suppresses orbiting fragments.

## Verification

Run `node --test tests/*.mjs` with Node 24. Automated checks use simulated Bedrock signals and inspect item data, resources and translations. The eight-player scenario verifies scheduling and query counts. It cannot measure Realm tick time.

On a backed-up world with the actual pack stack, check the following before general release.

1. Open a pre-update world with damaged, named, trimmed and enchanted Meteor gear worn and in containers. Inspect first- and third-person models, glint, PBR, tooltips and repair behaviour. Confirm ordinary falling and meteor showers.
2. Use one to four pieces in mixed sets. Try swords, maces, arrows, piercing arrows and tridents. Check actual event order, timings, the fixed centre, sounds, particle visibility, walls and uneven ground.
3. Verify a scaled Frontier pack and a boss with known maximum HP. Compare pre-modifier damage with actual damage after external buffs, armour, resistance and invulnerability frames. Check normal Martial, Ranged, Slayer and relic credit alongside Oathcaller, Wrathkindle and companions.
4. Overlap two wells. Swap gear, change dimensions, disconnect, and return before cooldown expiry. Check performance mode and Realm tick time in crowded Blackreach and, on a compatible expedition build, Alterrealm encounters.

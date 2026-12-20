# Awakened Azsilva · Myths & Magic 1.0.22

## Equipment and acquisition

| Item | Ordinary protection | Awakened protection | Durability |
|---|---:|---:|---:|
| `mm:awakened_azsilva_helmet` | 2 | 3 | 265 |
| `mm:awakened_azsilva_chestplate` | 6 | 8 | 340 |
| `mm:awakened_azsilva_leggings` | 6 | 6 | 325 |
| `mm:awakened_azsilva_boots` | 2 | 3 | 265 |

Both sets use enchantability 30, Azsilva Ingot repairs, the existing trim tag and +25% base mana regeneration per piece. Each awakened piece independently adds five percentage points of Arcane Ward capacity. Maximum capacity is 20%. No set bonus applies.

Craft one `mm:arcane_heart` with Terragna Residue in all corners, a Sparkling Crystal in the centre and Alchatite Ingots in all four remaining spaces. The `mm:awakening_template` has no crafting, duplication or loot source in this pack. For testing use `/give @s mm:awakening_template 4`. Place the template, the corresponding ordinary Azsilva piece and the Heart in the vanilla smithing table. Only ordinary armour is a recipe base.

## Creative equipment

The add-on marks each unlocked Awakened Azsilva piece in a Creative player's inventory with a distinct internal item property. At the next five-tick mana update, if the worn piece carries the same marker and the original is still in its slot with matching data, the add-on clears that slot. A normal move or swap needs no correction. Existing spares, unmarked items and copies that lose the marker are left alone. The add-on does not reconcile older duplicates on load. Survival uses native equipment handling.

## MineScape integration

Subscribe to `system.afterEvents.scriptEventReceive` in MineScape at startup. Filter for the ID `msfm:arcane_ward` and parse the message as JSON. This numeric channel follows the existing script-event bridge pattern. The `msfm:magic_display` text protocol is unchanged.

```json
{"player":"-4294967295","current":7.5,"maximum":15,"expires":12500}
```

| Field | Meaning |
|---|---|
| player | Opaque Bedrock player ID string. Match it to `player.id`. |
| current | Damage reduction in percentage points. Preserve fractions until display. |
| maximum | Equipped capacity in percentage points, 0 through 20. |
| expires | Absolute `system.currentTick` deadline in the current server session, or 0 when inactive. |

Compute remaining ticks as `Math.max(0, expires - system.currentTick)`. Divide by 20 for gameplay seconds. When remaining ticks reach zero, display zero charge even if the next update has not arrived. Treat missing state as zero. Clear the player's cache on leave and discard the entire cache on restart. Never persist tick deadlines.

Updates are change-driven, coalesced per player and sent in writable execution. A new cast at capacity refreshes the deadline. Consumption and expiry send zero current and zero expires. Removing the last piece sends all zeroes. Death and dimension changes reset state and the next equipment check restores capacity only. A listener starting mid-session must wait for the next change. Messages are display data only. Validate the payload and never apply damage reduction from the receiver.

## Combat and timing

The original five-tick mana pass supplies the four armour slots. Inventory changes involving the Ward tag and live reads during payment, resolution and incoming damage cover changes between passes. Stable Script API 2.10.0 lacks a dedicated armour-slot change event. An unequip and re-equip entirely between observations may be missed.

A scroll, staff or book pays the adjusted mana cost once. A delayed staff credits on success. A multi-spell book settles once all slots resolve, using the actual debit less actual refunds if at least one spell succeeded. A wholly failed cast grants nothing even when the original rules retain some mana. Roots and Snowflake additionally credit their actual ongoing drains, including fractional final payments. Health costs and regeneration are excluded. Each positive payment adds its value up to capacity and renews the 200-tick lifetime. No Ward data is saved to the world.

The entry point registers Ward after the pack's existing damage subscribers. The before-event multiplies positive eligible damage by `1 - current / 100` in place. The corresponding positive after-event consumes the charge. A cancelled or ineffective hit releases the reservation without spending charge. There is no extra damage event, healing, Resistance or absorption. Bedrock exposes no shared hit ID or cross-pack priority guarantee. A later cancellation can reserve the Ward until the next tick. Check simultaneous hits and relic cancellations with the full stack.

Fall, fireTick and wither bypass Ward. Direct fire is eligible. Stable 2.10.0 has no separate poison cause. Unattributed magic during Poison or Fatal Poison is treated as periodic. Direct magic with an attacker or projectile remains eligible. Unattributed direct magic during those effects can be indistinguishable from a tick. Health changes that bypass Bedrock hurt events are outside this hook.

## Verification

Run `node --test tests/*.mjs` from the repository root using Node 24. Tests cover pack definitions, texture references, translations, manifest pairing and simulated Script API events. They do not run the Bedrock engine.

Before enabling on a Realm, use a disposable copy of the world with the target Bedrock version and the full MineScape stack.

1. Check the content log and compare inventory, equipped and enchanted textures with and without PBR. Check mixed equipment, regeneration, protection totals, durability, enchantments, trims and ingot repairs.
2. Craft the Heart and test all four smithing operations. Verify a single Heart and template are consumed, names, damage, trims and enchantments transfer, and awakened items cannot be reused as bases. The [older Microsoft reference](https://github.com/MicrosoftDocs/minecraft-creator/blob/main/creator/Reference/Content/RecipeReference/Examples/RecipeDefinitions/minecraftRecipe_SmithingTransform.md) mentions a Netherite Ingot restriction. The [schema reference](https://github.com/MicrosoftDocs/minecraft-creator/blob/main/creator/Reference/Content/RecipeReference/Examples/RecipeDefinitions/recipe_smithing_transform.md) describes an item ID. Custom addition acceptance needs live confirmation. No scripted fallback is installed.
3. With two players, try discounted, failed, delayed, channelled and multi-slot casts. Check the numeric bridge for independent caps, no free charge, 200-tick refresh at the cap, expiry and resets on death, dimension change, relog and restart.
4. Check melee, projectile, explosion, direct fire and direct magic against an otherwise lethal hit. Repeat for a second unprotected hit. Verify fall, burning, Poison, Wither, zero damage and cancelled relic hits leave the charge intact. Test concurrent hits and relic multipliers for double mitigation.
5. In Creative, put two identical awakened pieces in different slots. Equip one from the hotbar, then repeat using the inventory screen. Within five ticks the original slot should empty and the spare should remain. Repeat with all four pieces and a normal armour swap. Confirm that each tooltip shows regeneration and Ward on separate lines.

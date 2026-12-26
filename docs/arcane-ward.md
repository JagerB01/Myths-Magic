# Armour: Azsilva, Aetherium and Requiem · Myths & Magic 1.0.38

Use with Bedrock Reimagined 1.1.33 or later. BR applies toughness, Requiem's extra armour, Dominion, the ward's damage reduction and the tooltips.

| Set (item IDs) | Armour | Toughness | Per piece |
|---|---|---|---|
| Azsilva (`mm:azsilva_*`) | 2/7/5/2 = 16 | 0.5 each = 2 | +20% mana regeneration |
| Aetherium (`mm:awakened_azsilva_*`) | 3/8/6/3 = 20 | 1.5 each = 6 | +33% mana regeneration, Attunement I |
| Requiem (`mm:demon_*`) | 5/15/11/5 = 36 | 6 each = 24 | Dominion I |

Requiem's items only give 3/8/6/3. BR counts them as 5/15/11/5, so change both together.

**Attunement.** Every successful spell adds 5 points of ward, from this pack or from BR's books (`mm:spell_cast`), up to 5 per worn piece. Each cast restarts the ten seconds. The next attack spends all of it. Only hits with an attacker count, never fall, burning, wither or thorns. This pack tracks the charge and BR takes it off after the armour maths (`wardFactor`), so 20 points are worth exactly 20%.

**Dominion.** +15% melee, ranged and magic damage and 10% damage reduction per piece, in BR (`intrinsicHurt`, `intrinsicDefense`). BR leaves out explosions, because TNT reports the same way as a spell, so this pack raises its own spell blasts (`blastDamage`).

**Degrading.** Requiem has 666 uses and no Unbreaking or Mending. A worn-out piece becomes `mm:degraded_requiem_*` in the inventory. It holds the enchantments as JSON in the dynamic property `mm:enchantments`, and MineScape's gold lines in `mm:special_lore`. Armour trims are not kept, because the Script API cannot read them. The Hymn of Renewal (`mm:hymn_of_renewal`, `requiemRestore.js`) goes in BR's Magical Anvil with a worn piece to fully repair it, or with a degraded one to restore it with those enchantments and lines. BR 1.1.42 and later refuse Ancient Bark on Requiem. Bound pieces from older versions turn into normal ones when their owner joins.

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


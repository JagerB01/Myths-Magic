# Alterrealm runs

Repeatable dungeon runs in the Alterrealm, since 1.0.47. Use with MineScape 1.6.139, Bedrock Reimagined 1.1.48 and Jagsby's Cauldron 0.0.60. Tested only against a simulated game.

## Commands (operators)

- `/mm:alterrealmruns true` opens runs, `false` closes them. Closed until set, and it stays as set.
- `/mm:alterrealmbackup "Player"` places that player's items from when they last entered in two barrels where you stand. The copy stays until the player's next run.
- `/mm:reloadalterrealm` retries a pending return or cleanup now.

## A run

1. Someone uses an Altered Key and picks a level up to the highest they have unlocked. The dungeon is generated before any key is taken.
2. Others with their own key and that level unlocked can join for 30 seconds.
3. The time limit is 2 minutes plus dungeon size. An Alterbeast kill adds 10 seconds. The Revoid comes after 2 minutes.
4. Time runs out with everyone alive: everyone keeps everything and has level + 5 unlocked.
5. Anyone dies, leaves, disconnects or the server restarts: the run is lost for all. Everyone gets back the inventory, worn items and experience they entered with. The key is gone.
6. If the game itself fails to run it, the key comes back too.

## How items are kept safe (`BP/scripts/expedition`)

- At entry, `vault.js` writes the inventory into two barrels in a private chunk of the Alterrealm, saves them as a world structure, loads it again and compares. If anything differs, entry is refused before the player moves.
- After a loss that copy replaces the inventory. It is compared again before and after. Nothing is rebuilt from item names, so data of other packs stays with the item.
- The outcome and everyone still owed their return are saved in one property (`mm:expedition_v1`: `run`, `owed`) before any inventory changes. Each step repeats safely after a restart. An absent player is settled when they come back and does not hold up the next run.
- If a copy cannot be read ten times in a row, the player is let go and told about the backup command.
- Things kept outside the inventory are refused inside: BR's bags, Sky Stars and filled mob nets, MineScape's XP lamps and Vault. Skills that use up items (Smithing, Cooking, Alchemy, Enchanting, Trading) pay no XP inside.

Bedrock saves players and the world separately, so a server crash at the wrong moment cannot be ruled out. That is what the backup copy is for.

## Cost

Nothing ticks while nobody is in a run. During one, the party is checked four times a second; deaths, exits and disconnects are events. Afterwards the dungeon is removed one 32 x 32 column at a time.

## Between the packs

- Scoreboard `mm_expedition`: `serial`, `reserved`, `live`, `level`, bounds `x0` to `z1`, `ms` and `mfs` answers, and a stage per player.
- `mm:exp_probe` (serial): MineScape and Mob Far Scaling answer on the scoreboard. Without Mob Far Scaling only level 0 can be run.
- `mm:exp_sync` (player ID): stage 1 to 2 before the copy, 3 to 4 after a loss, 5 to 6 after a win (brings the companion out).
- `mm:exp_done` (player ID): the player is back; BR pays quest rewards that waited.
- Player tags `mm:exp_prepare` and `mm:exp_member`.

// MM gear bonuses on top of Bedrock Reimagined mana. BR owns the mana pool, its maximum and its own regeneration.
import { world, system } from "@minecraft/server";
import { syncWard } from "./arcaneWard.js";
import { brMana, spendBrMana, hasAmulet } from "./brMagic.js";

const interval = 5;
const baseRegen = 1 * interval / 20; // BR restores 1 mana a second before its own speed-up
const pauseTicks = 30; // BR waits this long after mana is spent, so bonuses do too
const states = new Map();

function bonusShare(player, equippable) {
    let share = 0;
    for (const slot of ["Head", "Chest", "Legs", "Feet"]) {
        const item = equippable.getEquipment(slot);
        if (item?.hasTag("mm:boosted_mana_regen")) share += item.hasTag("mm:arcane_ward") ? 0.33 : 0.2; // Aetherium, Azsilva
    }
    if (hasAmulet(player, "sparkling_amulet")) share += 1;
    if (hasAmulet(player, "blazing_amulet")) share += 0.5;
    if (equippable.getEquipment("Head")?.hasTag("mm:mages_hat")) share = 24;
    return share;
}

// The Reduction effect. Level 1 only holds mana still, higher levels drain it.
function reductionLevel(player) {
    const board = world.scoreboard.getObjective("mm:reduction_lvl"), id = player.scoreboardIdentity;
    return board && id && board.hasParticipant(id) ? board.getScore(id) : undefined;
}

function updateMana(player, equippable) {
    const mana = brMana(player);
    if (mana === undefined || player.getGameMode() === "Creative") return;
    const reduction = reductionLevel(player);
    if (reduction !== undefined) {
        const drain = Math.min(mana, Math.max(0.01, baseRegen * reduction));
        if (drain > 0) spendBrMana(player, drain);
        states.delete(player.id);
        return;
    }
    const state = states.get(player.id) ?? { mana, resume: 0 };
    states.set(player.id, state);
    if (mana < state.mana - 0.005) {
        state.resume = system.currentTick + pauseTicks;
        state.full = undefined;
    } else if (state.gave && mana <= state.mana + 0.001) state.full = mana; // a bonus that did nothing: mana is full
    else if (state.full !== undefined && mana > state.full + 0.005) state.full = undefined;
    state.mana = mana;
    state.gave = false;
    if (system.currentTick < state.resume || state.full !== undefined) return;
    if (player.hasTag("mm:snowflake_active") || player.hasTag("mm:roots_active")) return;
    const share = bonusShare(player, equippable);
    if (!share) return;
    spendBrMana(player, -baseRegen * share);
    state.gave = true;
}

system.runInterval(() => {
    for (const player of world.getAllPlayers()) {
        if (!player.hasTag("mm:been_loaded")) player.addTag("mm:been_loaded");
        const equippable = player.getComponent("minecraft:equippable");
        if (!equippable) continue;
        syncWard(player, equippable.getEquipment("Head"), equippable.getEquipment("Chest"),
            equippable.getEquipment("Legs"), equippable.getEquipment("Feet"));
        updateMana(player, equippable);
    }
}, interval);

world.afterEvents.playerLeave.subscribe(({ playerId }) => states.delete(playerId));

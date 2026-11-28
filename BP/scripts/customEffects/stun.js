import { world, system } from "@minecraft/server";
import { createActiveWork } from "../activeWork.js";

const SCORE = "mm:stun_time";
const stunned = createActiveWork(entries => {
    const stunTime = world.scoreboard.getObjective(SCORE);
    for (const [id, player] of entries) {
        if (!player.isValid) {
            stunned.delete(id);
            continue;
        }
        const stunT = stunTime?.getScore(player);
        if (stunT === undefined || stunT < 1) {
            restoreInput(player);
            stunned.delete(id);
            continue;
        }
        tickStun(player, stunT);
        if (stunTime.addScore(player, -1) === 0) stunned.delete(id);
    }
});

function restoreInput(player) {
    player.inputPermissions.setPermissionCategory(1, true);
    player.inputPermissions.setPermissionCategory(2, true);
}

function tickStun(player, stunT) {
    if (stunT == 1) {
        player.inputPermissions.setPermissionCategory(1, true)
        player.inputPermissions.setPermissionCategory(2, true)
    } else {
        player.inputPermissions.setPermissionCategory(1, false)
        player.inputPermissions.setPermissionCategory(2, false)
    }
    if (player.hasTag("mm:demon_armour")) player.dimension.spawnParticle("mm:demon_armour_idle", player.location)
    player.addEffect("weakness", 5, { amplifier: 2, showParticles: false })

    if (stunT % 10 == 0) {
        player.runCommand('camerashake add @s 0.6 0.3 positional');
        player.playAnimation("animation.player.stun_mm")
    }
}

function restoreStun(player) {
    if ((world.scoreboard.getObjective(SCORE)?.getScore(player) ?? 0) > 0) stunned.set(player.id, player);
}

world.afterEvents.worldLoad.subscribe(() => {
    for (const player of world.getAllPlayers()) restoreStun(player);
});
world.afterEvents.playerSpawn.subscribe(({ player }) => restoreStun(player));
world.afterEvents.playerLeave.subscribe(({ playerId }) => stunned.delete(playerId));

system.afterEvents.scriptEventReceive.subscribe(({ id, sourceEntity, message }) => {
    if ((id !== "mm:stun" && id !== "mm:stun_add") || !sourceEntity?.isValid) return;
    const seconds = parseFloat(message);
    if (!Number.isFinite(seconds) || seconds <= 0) {
        console.warn("No valid stun duration specified");
        return;
    }
    if (sourceEntity.typeId !== "minecraft:player") {
        sourceEntity.addEffect("slowness", seconds * 20, { amplifier: 10, showParticles: false });
        return;
    }

    const duration = world.scoreboard.getObjective(SCORE) ?? world.scoreboard.addObjective(SCORE);
    const remaining = duration.getScore(sourceEntity) ?? 0;
    if (id === "mm:stun" && remaining > 1) {
        stunned.set(sourceEntity.id, sourceEntity);
        return;
    }
    duration.setScore(sourceEntity, remaining + Math.ceil(seconds * 20));
    stunned.set(sourceEntity.id, sourceEntity);
});

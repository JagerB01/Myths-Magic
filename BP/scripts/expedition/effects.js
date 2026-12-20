import { world, BlockVolume } from "@minecraft/server";
import { ground as spawnSpots } from "./region.js";

export function countdown(player,remaining) {
        player.startItemCooldown("power_item", Math.min(32767,remaining))
        // Advancement hook disabled: player.startItemCooldown("adv:alterrealm_checker", remaining)
        if (remaining <= 1800 && (remaining - 39) % 40 == 0) {
            var vol = (900 - remaining) / 1800
            if (vol < 0.01) vol = 0.01
            if (vol >= 0) player.playSound("alterrealm.tick", { volume: vol })
            const equippable = player.getComponent("minecraft:equippable")
            const main = equippable.getEquipment("Mainhand")
            const off = equippable.getEquipment("Offhand")
            if ((main && main.hasTag("mm:alterrealm_clock")) || (off && off.hasTag("mm:alterrealm_clock"))) {
                if (vol * 0.8 > 0) {
                    if (remaining <= 200 && (remaining - 39) % 20 == 0) {
                        player.playSound("alterrealm.tick_modified_final", { volume: vol * 1.4 })
                        if ((remaining - 39) % 80 == 0) {
                            player.playSound("alterrealm.tick_modified", { volume: vol * 1 })
                        }

                    } else if ((remaining - 39) % 80 == 0) {
                        player.playSound("alterrealm.tick_modified", { volume: vol * 1 })
                    }
                }
            }
        }
        if (remaining < 120) {
            if (player.getEffect("nausea") == undefined) {
                player.addEffect("nausea", 180)
            }
            player.runCommand("camerashake add @s 0.01 5 positional")
        }
        player.spawnParticle("mm:alterrealm_ambient",player.location);
}

export function spawnRevoid(dim,worldloc) {
    if (world.getDifficulty() == "Peaceful") return;
    const altWorldLoc = { x: worldloc.x, y: worldloc.y, z: worldloc.z }
    var solidGround
    for (const player of dim.getPlayers({ location: altWorldLoc, maxDistance: 256 })) {
        player.playSound("mob.revoid.warn", { volume: 0.5 })
    }
    var corner1 = { x: worldloc.x - 3, y: worldloc.y - 3, z: worldloc.z - 3 }
    var corner2 = { x: worldloc.x + 3, y: worldloc.y + 3, z: worldloc.z + 3 }
    var volume = dim.getBlocks((new BlockVolume(corner1, corner2)), {})
    for (const location of volume.getBlockLocationIterator()) {
        const block = dim.getBlock(location)
        if (block.typeId !== "minecraft:air" && spawnSpots.includes(block.typeId) && (block.above().typeId == "minecraft:air" || block.above().typeId == "mm:altermoss_growth") && (block.above(2).typeId == "minecraft:air" || block.above(2).typeId == "mm:altermoss_growth") && (block.above(3).typeId == "minecraft:air" || block.above(3).typeId == "mm:altermoss_growth")) {
            solidGround = block.above().location;
            break;
        }

    }
    if (solidGround !== undefined) {
        dim.spawnEntity("mm:revoid", solidGround, { spawnEvent: "mm:spawn_alterrealm_revoid" })
    } else {
        dim.spawnEntity("mm:revoid", altWorldLoc, { spawnEvent: "mm:spawn_alterrealm_revoid_crouched" })

    }
}

import { world, system } from "@minecraft/server";
import { openExpedition, enabled } from "../expedition/controller.js";

system.beforeEvents.startup.subscribe((event) => {
    event.itemComponentRegistry.registerCustomComponent("mm:altered_key", {
        onUse({ source }) {
            if (!enabled()) return;
            if (world.getDynamicProperty("mm:disablealterrealm") !== false) {
                return;
            }
            if (source.getDynamicProperty("mm:altered") == true) {
                return;
            }
            if (source.dimension.id == "mm:alterrealm") {
                return;
            }
            const maxRendDist = source.clientSystemInfo.maxRenderDistance;
            if (maxRendDist <= 12 && !source.hasTag("mm:altered_warn")) {
                source.sendMessage("§c§l[Warning] - §r§cOn low-end devices, entering the alterrealm alone may cause crashes or large lag spikes, proceed with caution!")
                source.addTag("mm:altered_warn")
            }
            source.dimension.playSound("item.altered_key.charge", source.location)
            source.dimension.spawnParticle("mm:altered_key_charge_0", source.location)
            source.dimension.spawnParticle("mm:altered_key_charge_1", source.location)
        },
        onCompleteUse({source}) {
            system.run(() => openExpedition(source).catch(error => {
                console.warn("[Alterrealm] Entry: " + error);
                if (source.isValid) source.playSound("item.altered_key.fail");
            }));
        }
    });
});

const alterblocks = [
    "mm:alterstone",
    "mm:mossy_alterstone",
    "mm:alterbedrock",
    "mm:altermoss_block",
    "mm:veiny_alterstone",
    "mm:unobtanium_ore"
]

function checkBelow(block) {
    const dim = block.dimension
    for (let i = 0; i < block.y; i++) {
        let blockLoc = { x: block.x, y: i, z: block.z }
        if (alterblocks.includes(dim.getBlock(blockLoc).typeId)) {
            return false
        } else {
            continue;
        }
    }
    return true;
}

function checkAbove(block) {
    const dim = block.dimension
    for (let i = dim.heightRange.max-1; i > block.y; i--) {
        let blockLoc = { x: block.x, y: i, z: block.z }
        if (alterblocks.includes(dim.getBlock(blockLoc).typeId)) {
            return false
        } else {
            continue;
        }
    }
    return true;
}


world.beforeEvents.playerBreakBlock.subscribe((e) => {
    const block = e.block;
    const player = e.player;
    if (!e.cancel && block.dimension.id === "mm:alterrealm" && player.getDynamicProperty("mm:altered") == true) {
        var changeBlock = false

        if (changeBlock == false && checkBelow(block) == true) {
            changeBlock = true
        }

        if (changeBlock == false && checkAbove(block) == true) {
            changeBlock = true
        }
        if (changeBlock == false && (checkAbove(block.west()) == true || checkBelow(block.west()) == true)) {
            changeBlock = true
        }
        if (changeBlock == false && (checkAbove(block.east()) == true || checkBelow(block.east()) == true)) {
            changeBlock = true
        }
        if (changeBlock == false && (checkAbove(block.north()) == true || checkBelow(block.north()) == true)) {
            changeBlock = true
        }
        if (changeBlock == false && (checkAbove(block.south()) == true || checkBelow(block.south()) == true)) {
            changeBlock = true
        }

        if (changeBlock == true) {
            if (block.typeId == "mm:alterbedrock") e.cancel = true;
            system.run(() => {
                block.dimension.spawnParticle("mm:alterbedrock_shift", block.bottomCenter())
                block.dimension.playSound("block.alterbedrock.shift", block.center())
                block.setType("mm:alterbedrock")
            })
        }
    }
})

world.beforeEvents.itemUse.subscribe((e) => {
    const item = e.itemStack;
    const player = e.source;
    if (player.getDynamicProperty("mm:altered") == true) {
        if (item.typeId == "minecraft:chorus_fruit" || item.typeId == "minecraft:ender_pearl") {
            e.cancel = true;
        }
    }
})

//music

system.runInterval(() => {
    for (const player of world.getPlayers({ tags: ["mm:bg_music_alterrealm"] })) {
        const dim = player.dimension
        if(dim.id == "mm:alterrealm") {
            if(world.getDynamicProperty("mm:revoid_spawn_countdown") <= -1) {
                player.removeTag("mm:bg_music_alterrealm")
                player.addTag("mm:bg_music_revoid")
                player.playMusic("music.game.revoid", {loop: true, fade:1})
            }
        } else {
            player.removeTag("mm:bg_music_playing")
            player.removeTag("mm:bg_music_alterrealm")
            player.stopMusic()
        }
    }
    for (const player of world.getPlayers({ tags: ["mm:bg_music_revoid"] })) {
        const dim = player.dimension
        if(dim.id == "mm:alterrealm") {
                        if(world.getDynamicProperty("mm:revoid_spawn_countdown") > -1) {
                player.removeTag("mm:bg_music_revoid")
                player.addTag("mm:bg_music_alterrealm")
                player.playMusic("music.game.alterrealm_bg", {loop: true, fade:1})
            }
        } else {
            player.removeTag("mm:bg_music_playing")
            player.removeTag("mm:bg_music_revoid")
            player.stopMusic()
        }
    }
    for(const player of world.getPlayers({excludeTags:["mm:bg_music_playing"]})) {
        if(player.dimension.id == "mm:alterrealm") {
            player.addTag("mm:bg_music_playing")
            player.addTag("mm:bg_music_alterrealm")
            player.playMusic("music.game.alterrealm_bg", {loop: true, fade:1})
        }
    }
    for (const player of world.getPlayers({ tags: ["alylica:music_playing"] })) {
        for (const tag of player.getTags()) if (tag.includes("mm:") && tag.includes("bg_music")) player.removeTag(tag)
        //player.stopMusic()
    }
}, 5)

world.afterEvents.playerJoin.subscribe((e) => {
    system.runTimeout(() => {
        const player = world.getEntity(e.playerId)
        if (!player?.isValid) return;
        for (const tag of player.getTags()) if (tag.includes("mm:") && tag.includes("bg_music")) player.removeTag(tag)
    }, 200)
})

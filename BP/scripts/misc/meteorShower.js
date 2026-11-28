import {
    world,
    system
} from "@minecraft/server";

const baseChance = 1
const maxIntervalSeconds = 3
const maxDropOffSeconds = 1
const minPlayerDist = 1
const maxPlayerDist = 60
const offsetY = 90

//vector bullshit pt1
export function getDirection(from, to) {
    const distance = Math.hypot(from.x - to.x, from.y - to.y, from.z - to.z);
    if (distance == 0) return { x: 0, y: 0, z: 0 };

    return {
        x: (to.x - from.x) / distance,
        y: (to.y - from.y) / distance,
        z: (to.z - from.z) / distance
    };
}
//vector bullshit pt2
export function makeVector(vector, strength) {
    var vx = vector.x
    var vz = vector.z

    return { x: vx * strength, z: vz * strength }
}

function clampValue(value, min, max) {
    var newVal = value
    if (newVal > max) newVal = max
    if (newVal < min) newVal = min
    return newVal
}
function getDistanceBetween(target, entity) {
    const tloc = target.location
    const eloc = entity.location
    return Math.hypot(eloc.x - tloc.x, eloc.y - tloc.y, eloc.z - tloc.z)
}

world.afterEvents.worldLoad.subscribe((e) => {
    const chance = world.getDynamicProperty("mm:meteor_chance")
    if (chance == undefined) world.setDynamicProperty("mm:meteor_chance", baseChance)
    const active = world.getDynamicProperty("mm:meteor_active")
    if (active == undefined) world.setDynamicProperty("mm:meteor_active", false)
    const isNight = world.getDynamicProperty("mm:is_night")
    if (isNight == undefined) world.setDynamicProperty("mm:is_night", false)
})

system.runInterval(() => {
    const isNight = world.getDynamicProperty("mm:is_night")
    const time = world.getTimeOfDay()
    if (isNight == false) {
        if (time >= 12523 && time <= 22677) becomeNight()
    }
    if (isNight == true) {
        if (time < 12523 || time > 22677) becomeDay()
    }
})

function playMeteorSound(sound) {
    for (const player of world.getDimension("minecraft:overworld").getPlayers()) {
        if (player.location.y > 40) player.playSound(sound, { volume: 0.66 })
    }
}

function becomeNight() {
    world.setDynamicProperty("mm:is_night", true)
    if (world.gameRules.doWeatherCycle == true) {
        const chance = world.getDynamicProperty("mm:meteor_chance")
        const rand = Math.random() * 100
        if (rand < chance) {
            playMeteorSound("weather.meteor.ambience_alternate")
            var alt = false
            system.runInterval(() => {
                if (world.getDynamicProperty("mm:meteor_active") == false) return;
                if (alt) {
                    playMeteorSound("weather.meteor.ambience_alternate")
                    alt = false
                } else {
                    playMeteorSound("weather.meteor.ambience")
                    alt = true
                }
            }, 1900)
            world.setDynamicProperty("mm:meteor_active", true)
            world.setDynamicProperty("mm:meteor_chance", -2)
        } else {
            if (chance < -5) {
                world.setDynamicProperty("mm:meteor_chance", -5)
            } else if (chance < 1) {
                world.setDynamicProperty("mm:meteor_chance", chance + 1)
            } else {
                world.setDynamicProperty("mm:meteor_chance", Math.round((chance + (Math.round(Math.random() * 2))) * 1.1))
            }
            if (world.getDynamicProperty("mm:meteor_chance") > 33) world.setDynamicProperty("mm:meteor_chance", 33)
        }
    }
}

function becomeDay() {
    if (world.getDynamicProperty("mm:meteor_active") && world.gameRules.doWeatherCycle == true) {
        world.setDynamicProperty("mm:meteor_active", false)

    }
    world.setDynamicProperty("mm:is_night", false)
}


//detect overworld players in meteorshowwer
system.runInterval(() => {
    if (!world.getDynamicProperty("mm:meteor_active")) return;
    const dim = world.getDimension("minecraft:overworld")
    for (const player of dim.getPlayers()) {
        var meteorTimer = player.getDynamicProperty("mm:meteor_timer")
        if (!meteorTimer || meteorTimer < 1) {
            meteorTimer = Math.round((maxIntervalSeconds * 20) - Math.random() * (maxDropOffSeconds * 20))
            player.setDynamicProperty("mm:meteor_timer", meteorTimer)
        }
        if (meteorTimer == 1) {
            var spawnMeteor = true
            for (const otherPlayer of player.dimension.getPlayers({ location: player.location, maxDistance: 64 })) {
                if (otherPlayer.id > player.id) spawnMeteor = false
            }
            const y = player.location.y
            var randomOffsetX = Math.random() * maxPlayerDist - maxPlayerDist / 2
            if (randomOffsetX > 0) randomOffsetX += minPlayerDist
            if (randomOffsetX <= 0) randomOffsetX -= minPlayerDist
            var randomOffsetZ = Math.random() * maxPlayerDist - maxPlayerDist / 2
            if (randomOffsetZ > 0) randomOffsetZ += minPlayerDist
            if (randomOffsetZ <= 0) randomOffsetZ -= minPlayerDist
            randomOffsetX -= 10
            randomOffsetX -= Math.random() * 30
            var newOffsetY = offsetY
            if (y + newOffsetY > 319) newOffsetY -= (y + newOffsetY - 320)
            var finalyY = player.location.y + newOffsetY
            var topMost = dim.getTopmostBlock({ x: player.location.x + randomOffsetX, z: player.location.z + randomOffsetZ })
            if (topMost) topMost = topMost.y
            if (!topMost) topMost = finalyY
            if (topMost > finalyY) finalyY = clampValue(topMost + 64, topMost, 320)
            finalyY = clampValue(finalyY, 120, 320)
            const spawnLoc = {
                x: player.location.x + randomOffsetX,
                y: finalyY,
                z: player.location.z + randomOffsetZ
            }
            const blockAtLoc = dim.getBlock(spawnLoc)
            if (!blockAtLoc || blockAtLoc.isAir == false) spawnMeteor = false
            if (spawnMeteor) {
                const tickingAreaManager = world.tickingAreaManager;
                const tickId = `mm:anchor_${player.id}`
                tickingAreaManager.createTickingArea(tickId, {
                    dimension: dim,
                    from: spawnLoc,
                    to: spawnLoc
                })
                system.runTimeout(() => {
                    const meteor = dim.spawnEntity("mm:meteorite", spawnLoc, { spawnEvent: "mm:world_meteor" })
                    for (let player of dim.getPlayers({ location: spawnLoc, maxDistance: 128 })) {
                        var distance = 1 - getDistanceBetween(player, meteor) / 128
                        if (distance > 1) distance = 1
                        player.playSound("weather.meteor.woosh", { volume: distance })
                    }
                    meteor.getComponent("projectile").shoot({
                        x: 0.3 + (Math.random() * 0.1), y: -0.4 - (Math.random() * 0.1), z: Math.random() * 0.1 - 0.05
                    })
                    system.runTimeout(() => {
                        tickingAreaManager.removeTickingArea(tickId)
                    }, 1)
                }, 1)
            }
        } else {
            if (player.location.y > 50) {
                if (meteorTimer % 3 == 0) {
                    player.spawnParticle("mm:meteor_shower_ambient", player.location)
                }
                if (meteorTimer % 66 == 6) {
                    if (Math.random() > 0.5) {
                        player.spawnParticle("mm:meteor_shower_ambient_stars", player.location)
                        dim.playSound("weather.meteor.woosh_far", player.location, { volume: 0.44 })
                    } else {
                        player.spawnParticle("mm:meteor_shower_ambient_stars_farther", player.location)
                        dim.playSound("weather.meteor.woosh_far", player.location, { volume: 0.25 })

                    }
                }
            }
        }
        player.setDynamicProperty("mm:meteor_timer", meteorTimer - 1)
    }
})




//meteor behaviour

function meteorImpact(dim, loc, meteorProjectile) {
    dim.playSound("weather.meteor.explode", loc, { pitch: 1, volume: 1 })
    dim.playSound("spell.terraform.platform_rise", loc, { pitch: 1 })
    dim.spawnParticle("mm:meteor_groundhit", loc)
    dim.spawnParticle("mm:meteor_explosion", loc)
    dim.spawnParticle("mm:meteor_explosion", loc)
    dim.spawnParticle("mm:meteor_explosion", loc)
    dim.spawnParticle("mm:meteor_hit_0", loc)
    if (Math.random() > 0.75) {
        dim.runCommand(`loot spawn ${loc.x} ${loc.y} ${loc.z} loot "blocks/fallen_meteor"`)
        dim.spawnParticle("mm:meteor_distance_beam", { x: loc.x, y: loc.y + 2, z: loc.z })
    }
    const tickingAreaManager = world.tickingAreaManager;
    const tickId = `mm:anchor_${meteorProjectile.id}`
    tickingAreaManager.createTickingArea(tickId, {
        dimension: dim,
        from: loc,
        to: loc
    })
    system.runTimeout(() => {

        tickingAreaManager.removeTickingArea(tickId)
    }, 20)
    meteorProjectile.remove()
}

world.afterEvents.projectileHitBlock.subscribe((e) => {
    const entity = e.projectile;
    const loc = e.location;
    const dim = e.dimension;
    if (!entity || !entity.isValid) return;
    if (entity.typeId == "mm:meteorite") {
        const world = entity.getProperty("mm:world_meteor")
        if (!world) return;
        meteorImpact(dim, loc, entity)
    }
})
world.afterEvents.projectileHitEntity.subscribe((e) => {
    const entity = e.projectile;
    const dim = e.dimension
    const loc = e.location;
    if (!entity || !entity.isValid) return;
    if (entity.typeId == "mm:meteorite") {
        const world = entity.getProperty("mm:world_meteor")
        if (!world) return;
        meteorImpact(dim, loc, entity)
    }
})

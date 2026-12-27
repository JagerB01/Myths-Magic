import { extend } from "../expedition/controller.js";
import {
    world,
    system
} from "@minecraft/server";


world.afterEvents.entityDie.subscribe((e) => {
    const { deadEntity, damageSource } = e;
    if (!deadEntity) return;
    if (!damageSource.damagingEntity) return;
    const damager = damageSource.damagingEntity;
    if (!deadEntity.isValid) return;
    if (deadEntity.matches({ families: ["alterrealm_mob"] })) {
        if (damager.typeId !== "minecraft:player") return;
        if (damager.getDynamicProperty("mm:altered") == false) return;
        const score = world.scoreboard.getObjective("mm:altered_time")
        if (score.getScore(damager) > 100) {
            extend(damager.id,200)
            for (let i = 0; i < 20; i++) {
                system.runTimeout(() => {
                    if (!damager.isValid || !damager.hasTag("mm:exp_member")) return;
                    damager.playSound("alterrealm.tick", { volume: 0.5, pitch: 1.3 + i / 10 })
                }, i)
            }
        }
    }
})
// Existing worlds, trims and smithing recipes keep the four Meteor identifiers.
import { EntityDamageCause, MolangVariableMap, system, world } from "@minecraft/server";
import { createActiveWork } from "../activeWork.js";

const equipment = [
    ["Head", "mm:meteor_helmet"], ["Chest", "mm:meteor_chestplate"],
    ["Legs", "mm:meteor_leggings"], ["Feet", "mm:meteor_boots"]
];
const radius = 6, duration = 40, cooldown = 200;
const fields = createActiveWork(updateFields);
const ready = new Map();
const arrows = new Set();
const melee = new Map();
let meleeTick;
let challenge;

// The optional advancements module stays disabled unless the pack enables it.
export function onGravityWellChallenge(callback) {
    challenge = callback;
}

// Mirror MineScape Oathcaller, plus the two Myths & Magic mini-bosses.
const bosses = new Set([
    "minecraft:ender_dragon", "minecraft:wither", "minecraft:warden", "minecraft:elder_guardian",
    "panascais_end:void_dragon", "dungeons:nameless_one", "dungeons:wretched_wraith",
    "dungeons:boss_wildfire", "mm:sacred_statue", "mm:guardian_myth"
]);

function classify(entity) {
    const id = entity.typeId;
    if (id === "minecraft:player" || id === "minecraft:item" || id.startsWith("mscompanion:") ||
        entity.hasTag("friendly") || entity.hasComponent("minecraft:is_tamed") ||
        entity.getComponent("minecraft:tameable")?.isTamed) return;
    if ((id === "jagsby_nether:crimson_skitterchest" || id === "jagsby_nether:warped_skitterchest") &&
        entity.getProperty("jagsby_nether:tamed") === true) return;
    const family = entity.getComponent("minecraft:type_family");
    const has = key => family?.hasTypeFamily(key);
    if (has("companion") || has("friendly") || has("ignore") || has("inanimate")) return;
    if (bosses.has(id) || has("boss") || has("miniboss") || entity.hasTag("mobfarscaling_boss_scaled"))
        return "boss";
    if (has("monster") || has("hostile")) return has("gravity_immune") ? "immovable" : "mob";
}

function capture(field, target) {
    if (!target.isValid || target.dimension.id !== field.dimension.id) return;
    const location = target.location;
    const dx = field.centre.x - location.x, dy = field.centre.y - location.y, dz = field.centre.z - location.z;
    if (dx*dx + dy*dy + dz*dz > radius*radius) return;
    const kind = classify(target);
    if (!kind) return;
    const health = target.getComponent("minecraft:health");
    if (health?.currentValue > 0 && health.effectiveMax > 0)
        return { target, kind, dx, dy, dz, maximum: health.effectiveMax };
}

function attract({ target, dx, dy, dz }, age) {
    // Short leases let another field or stronger slow survive cancellation.
    if (age % 4 === 0) {
        const slow = target.getEffect("slowness");
        if (!slow || slow.amplifier < 1 || (slow.amplifier === 1 && slow.duration <= 4))
            target.addEffect("slowness", Math.min(4, duration - age), { amplifier: 1, showParticles: false });
    }
    const velocity = target.getVelocity();
    // Aim for an inward velocity, damping near the centre. Bedrock handles
    // collision. Never clear velocity, move by command or teleport a target.
    const gain = Math.min(0.18, 0.36 / Math.max(1, Math.hypot(dx, dy, dz)));
    const x = dx * gain - velocity.x, z = dz * gain - velocity.z;
    const y = Math.abs(dy) < 0.4 ? 0 : Math.max(-0.15, Math.min(0.15, dy * gain - velocity.y));
    const scale = Math.min(0.65, 0.26 / Math.max(0.001, Math.hypot(x, y, z)));
    target.applyImpulse({ x: x * scale, y: y * scale, z: z * scale });
}

function visuals(field, age) {
    const { dimension, centre, reduced } = field;
    try {
        if (age === 0 || age === duration) {
            const sound = age ? "collapse" : "resonance";
            dimension.playSound("item.astralith." + sound, centre, { volume: 0.85 });
        }
        if (age === duration) {
            dimension.spawnParticle("mm:gravity_collapse", centre);
            return;
        }
        const variables = new MolangVariableMap();
        variables.setFloat("variable.radius", radius * (1 - age / duration));
        dimension.spawnParticle("mm:gravity_ring", centre, variables);
        if (!reduced) dimension.spawnParticle("mm:gravity_fragments", centre, variables);
    } catch { /* An unloaded particle origin must not cancel combat. */ }
}

function detonate(field, captured) {
    const fraction = 0.015 * field.pieces * Math.min(5, captured.length);
    // One attributed magic event like Wrathkindle. MineScape handles real HP
    // loss, kill credit and modifiers. Never award XP or fake a second attack.
    for (const { target, kind, maximum } of captured) {
        if (!target.isValid || target.dimension.id !== field.dimension.id) continue;
        try {
            target.applyDamage(maximum * fraction / (kind === "boss" ? 3 : 1), {
                cause: EntityDamageCause.magic, damagingEntity: field.player
            });
        } catch { /* Another hit can remove a target during the collapse. */ }
    }
    if (captured.length >= 5) challenge?.(field.player);
}

function step(field, age) {
    if (age % 10 === 0) visuals(field, age);
    const captured = [];
    for (const [id, target] of field.targets) {
        try {
            const member = capture(field, target);
            if (!member) field.targets.delete(id);
            else if (age === duration) captured.push(member);
            else if (member.kind === "mob") attract(member, age);
        } catch { field.targets.delete(id); }
    }
    if (age === duration) detonate(field, captured);
}

function updateFields(entries) {
    for (const [id, field] of entries) {
        const age = system.currentTick - field.start;
        if (!field.player.isValid || field.player.dimension.id !== field.dimension.id) {
            fields.delete(id);
        } else if (age >= duration) {
            fields.delete(id);
            step(field, duration);
        } else if (age > 0 && age % 2 === 0) step(field, age);
    }
}

function activate(player, victim, projectile) {
    const now = system.currentTick;
    if ((ready.get(player.id) ?? 0) > now || !victim.isValid ||
        player.dimension.id !== victim.dimension.id) return;
    const gear = player.getComponent("minecraft:equippable");
    let pieces = 0;
    for (const [slot, id] of equipment) if (gear?.getEquipment(slot)?.typeId === id) pieces++;
    if (!pieces || !classify(victim)) return;
    if (projectile) {
        // A piercing projectile only rolls once, even on a failed roll.
        const id = projectile.id;
        if (arrows.has(id)) return;
        arrows.add(id);
        system.runTimeout(() => arrows.delete(id), cooldown);
    }
    if (Math.random() >= pieces / 20) return;
    const centre = { ...victim.location }, dimension = victim.dimension;
    const targets = new Map();
    // One radius-limited query at activation. No subsequent world scans.
    for (const target of dimension.getEntities({ location: centre, maxDistance: radius })) {
        if (target.isValid) targets.set(target.id, target);
    }
    const id = player.id;
    const field = { player, centre, dimension, targets, pieces, start: now,
        reduced: world.getDynamicProperty("mm:performancemode") === true };
    ready.set(id, now + cooldown);
    system.runTimeout(() => {
        if (ready.get(id) === now + cooldown) ready.delete(id);
    }, cooldown);
    fields.set(id, field);
    step(field, 0);
}

// Some MM spells report entityAttack. Require the actual swing contact and
// a positive hurt event for the same player and victim, in either order.
function meleeEvidence(player, victim, flag) {
    if (player?.typeId !== "minecraft:player" || !player.isValid || !victim?.isValid) return;
    if (meleeTick !== system.currentTick) {
        meleeTick = system.currentTick;
        melee.clear();
    }
    const key = player.id + "/" + victim.id;
    const previous = melee.get(key) ?? 0;
    if (previous & flag) return;
    melee.set(key, previous | flag);
    if (previous) activate(player, victim);
}

world.afterEvents.entityHitEntity.subscribe(({ damagingEntity, hitEntity }) => meleeEvidence(damagingEntity, hitEntity, 1));
world.afterEvents.entityHurt.subscribe(({ hurtEntity, damageSource, damage }) => {
    if (!(damage > 0)) return;
    const { cause, damagingEntity: source, damagingProjectile: projectile } = damageSource;
    if (!projectile && (cause === EntityDamageCause.entityAttack || cause === EntityDamageCause.maceSmash)) {
        meleeEvidence(source, hurtEntity, 2);
        return;
    }
    if (cause !== EntityDamageCause.projectile && cause !== EntityDamageCause.entityAttack) return;
    let owner;
    try { owner = projectile?.getComponent("minecraft:projectile")?.owner; }
    catch { /* The engine can discard the projectile before hurt callbacks. */ }
    const player = owner ?? source;
    if (player?.typeId !== "minecraft:player" || !player.isValid) return;
    if (source && source.id !== player.id && source.id !== projectile?.id) return;
    // Some ranged hurt events retain only the shooter. The hit is still
    // attributable, but repeated deliveries in the same tick get one roll.
    activate(player, hurtEntity, projectile ?? { id: "shot/" + player.id + "/" + system.currentTick });
});

function cleanLegacy(player) {
    for (const tag of ["mm:meteor_armour_drop_active", "mm:meteor_armour_temp"])
        if (player.hasTag(tag)) player.removeTag(tag);
    for (const key of ["mm:airtime", "mm:airtime_o", "mm:former_height"])
        if (player.getDynamicProperty(key) !== undefined) player.setDynamicProperty(key, undefined);
}
world.afterEvents.worldLoad.subscribe(() => world.getAllPlayers().forEach(cleanLegacy));
world.afterEvents.playerSpawn.subscribe(({ player }) => cleanLegacy(player));
world.afterEvents.playerLeave.subscribe(({ playerId }) => fields.delete(playerId));
world.afterEvents.playerDimensionChange.subscribe(({ player }) => fields.delete(player.id));

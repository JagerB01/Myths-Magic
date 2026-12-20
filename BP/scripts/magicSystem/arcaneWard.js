import { system, world, EntityDamageCause } from "@minecraft/server";
import { bridgeArcaneWard } from "../bridge_display.js";

const wards = new Map();
const queued = new Set();
const duration = 200;

// Coalesce changes and keep sendScriptEvent out of restricted before-events.
function publish(id) {
    if (queued.has(id)) return;
    queued.add(id);
    system.run(() => {
        if (queued.delete(id)) bridgeArcaneWard(id, wards.get(id));
    });
}

function clearCharge(id, ward) {
    ward.current = 0;
    ward.expires = 0;
    ward.pending = undefined;
    publish(id);
}

function reset(id) {
    if (wards.delete(id)) publish(id);
}

function capacity(item) {
    return item?.hasTag("mm:arcane_ward") ? 5 : 0;
}

// Reuse the mana regeneration pass's four equipment reads. No idle state
// for players without awakened armour.
export function syncWard(player, head, chest, legs, feet) {
    const maximum = capacity(head) + capacity(chest) + capacity(legs) + capacity(feet);
    const id = player.id;
    let ward = wards.get(id);
    if (!maximum) {
        if (ward) reset(id);
        return;
    }
    if (!ward) {
        ward = { current: 0, maximum: 0, expires: 0, timer: false };
        wards.set(id, ward);
    }
    if (ward.maximum !== maximum) {
        ward.maximum = maximum;
        ward.current = Math.min(ward.current, maximum);
        publish(id);
    }
    if (ward.expires && system.currentTick >= ward.expires) clearCharge(id, ward);
    return ward;
}

// Also check live equipment at the point of use, including between regen ticks.
function equippedWard(player) {
    const gear = player.getComponent("minecraft:equippable");
    return syncWard(player, gear?.getEquipment("Head"), gear?.getEquipment("Chest"),
        gear?.getEquipment("Legs"), gear?.getEquipment("Feet"));
}

// At most one outstanding check per ward, even for continuous mana drains.
function scheduleExpiry(id, ward) {
    if (ward.timer) return;
    ward.timer = true;
    system.runTimeout(() => {
        ward.timer = false;
        if (wards.get(id) !== ward || !ward.expires) return;
        if (system.currentTick < ward.expires) scheduleExpiry(id, ward);
        else clearCharge(id, ward);
    }, ward.expires - system.currentTick);
}

function charge(id, ward, spent) {
    if (!ward || !(spent > 0) || !Number.isFinite(spent)) return;
    ward.current = Math.min(ward.maximum, ward.current + spent);
    ward.expires = system.currentTick + duration;
    scheduleExpiry(id, ward);
    publish(id);
}

export function channelWard(player, spent) {
    if (spent > 0) charge(player.id, equippedWard(player), spent);
}

// A book pays once, even when its slots resolve in a different order.
// Settle once after all refunds. A removed ward or previous life cannot
// credit a delayed staff impact to a new set of armour.
export function beginWardCast(player, spent, count = 1) {
    const ward = equippedWard(player);
    if (!ward || !(spent > 0)) return;
    const maximum = ward.maximum;
    let succeeded = false;
    return (success, refunded = 0) => {
        succeeded ||= success;
        spent -= refunded;
        if (--count !== 0 || !succeeded || !player.isValid || wards.get(player.id) !== ward) return;
        if (equippedWard(player) === ward) charge(player.id, ward, Math.min(maximum, spent));
    };
}

function bypassesWard(player, source) {
    const cause = source.cause;
    if (cause === EntityDamageCause.fall || cause === EntityDamageCause.fireTick ||
        cause === EntityDamageCause.wither) return true;
    // Stable 2.10 has no poison cause. Keep attributed direct magic eligible.
    return cause === EntityDamageCause.magic && !source.damagingEntity && !source.damagingProjectile &&
        (player.getEffect("poison") || player.getEffect("fatal_poison"));
}

function beforeHurt(event) {
    const { hurtEntity: player, damageSource: source } = event;
    if (event.cancel || !(event.damage > 0) || !wards.get(player.id)?.current) return;
    const ward = equippedWard(player);
    if (!ward?.current || ward.pending || bypassesWard(player, source)) return;

    event.damage *= 1 - ward.current / 100;
    // Reserve the hit until Bedrock confirms it. A later cancellation has
    // no after-event, so release unconfirmed reservations next tick.
    const hit = { cause: source.cause, attacker: source.damagingEntity?.id };
    ward.pending = hit;
    system.runTimeout(() => {
        if (ward.pending === hit) ward.pending = undefined;
    }, 1);
}

function afterHurt({ hurtEntity, damageSource, damage }) {
    const ward = wards.get(hurtEntity.id);
    const hit = ward?.pending;
    if (!hit || hit.cause !== damageSource.cause || hit.attacker !== damageSource.damagingEntity?.id) return;
    ward.pending = undefined;
    if (damage > 0) clearCharge(hurtEntity.id, ward);
}

// Called by the entry point after the pack's other damage subscriptions.
export function installArcaneWard() {
    const players = { entityFilter: { type: "minecraft:player" } };
    world.beforeEvents.entityHurt.subscribe(beforeHurt, players);
    world.afterEvents.entityHurt.subscribe(afterHurt, players);
    world.afterEvents.entityDie.subscribe(({ deadEntity }) => reset(deadEntity.id),
        { entityTypes: ["minecraft:player"] });
    world.afterEvents.playerInventoryItemChange.subscribe(({ player }) => equippedWard(player),
        { includeTags: ["mm:arcane_ward"] });
    world.afterEvents.playerDimensionChange.subscribe(({ player }) => reset(player.id));
    world.afterEvents.playerLeave.subscribe(({ playerId }) => {
        wards.delete(playerId);
        queued.delete(playerId);
    });
}

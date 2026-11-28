import { DimensionTypes, system, world } from "@minecraft/server";

export function createActiveWork(update, interval = 1) {
    const entries = new Map();
    let timer;
    return {
        get: key => entries.get(key),
        values: () => entries.values(),
        set(key, value) {
            entries.set(key, value);
            if (timer === undefined) timer = system.runInterval(() => update(entries), interval);
        },
        delete(key) {
            entries.delete(key);
            if (entries.size === 0 && timer !== undefined) {
                system.clearRun(timer);
                timer = undefined;
            }
        },
    };
}

export function trackLoadedEntities(typeId, update, interval = 1, onLoad) {
    const active = createActiveWork(entries => {
        for (const [id, entity] of entries) {
            if (entity.isValid) update(entity);
            else active.delete(id);
        }
    }, interval);
    function track(entity) {
        if (!entity.isValid || entity.typeId !== typeId) return;
        active.set(entity.id, entity);
        onLoad?.(entity);
    }
    world.afterEvents.entitySpawn.subscribe(({ entity }) => track(entity));
    world.afterEvents.entityLoad.subscribe(({ entity }) => track(entity));
    world.afterEvents.entityRemove.subscribe(({ removedEntityId }) => active.delete(removedEntityId));
    world.afterEvents.worldLoad.subscribe(() => {
        for (const type of DimensionTypes.getAll()) {
            for (const entity of world.getDimension(type.typeId).getEntities({ type: typeId })) track(entity);
        }
    });
    return active;
}

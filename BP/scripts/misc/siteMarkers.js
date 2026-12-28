import { system, BlockTypes } from "@minecraft/server";
/* Site markers: a structure's hidden marker reports it to Frontier when a player first comes within 48 blocks.
   Frontier removes the marker once the site is saved, so each one is reported once. */
const SITE_KINDS = [["abandoned_graves", "Abandoned Graves"], ["altercult_lair", "Altercult Lair"], ["arid_remnants", "Arid Remnants"], ["coven_ruins", "Coven Ruins"], ["guardian_lookout", "Guardian Lookout"], ["polar_dungeon", "Polar Dungeon"], ["sanctuary", "Sanctuary"], ["scrubel_treasure_pile", "Scrubel Treasure Pile"], ["sparkling_geode", "Sparkling Geode"], ["sparkling_tower", "Sparkling Tower"], ["tower_ruin", "Tower Ruin"]];
system.beforeEvents.startup.subscribe(({ blockComponentRegistry }) => {
  blockComponentRegistry.registerCustomComponent("mm:report_site", {
    onTick({ block }) {
      const { dimension, location: { x, y, z }, permutation } = block;
      const site = SITE_KINDS[permutation.getState("mm:site_a") + 16 * permutation.getState("mm:site_b")];
      if (!site || !BlockTypes.get("jagsby_frontier:village_charter")) return;
      // Tall places can be seen from far below, but a dungeon should not show from high above it.
      const near = dimension.getPlayers().some(({ location: p }) => Math.hypot(p.x - x, p.z - z) <= 48 && p.y - y <= 48);
      if (near) system.sendScriptEvent("jagsby_frontier:site", JSON.stringify({ x, y, z, d: dimension.id, k: site[0], n: site[1] }));
    }
  });
});

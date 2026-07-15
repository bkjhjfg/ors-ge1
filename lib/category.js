'use strict';

// OSRS's live price API does not publish an official item category (verified against
// /mapping — it only has examine/highalch/icon/id/limit/lowalch/members/name/value), so
// this is a best-effort keyword guess, not authoritative GE data. Order matters: more
// specific patterns are checked first. Uses word boundaries to avoid substrings matching
// inside unrelated names (e.g. "bar" inside "Barrows gloves").
const RULES = [
  // "rune"/"runes" only matches at the END of the name (elemental/combat runes are always
  // "<Type> rune(s)") — NOT as a leading word, which is the Rune-tier armour/weapon prefix
  // ("Rune platebody", "Rune scimitar") and belongs in Weapons/Armour instead.
  { category: 'Runes & Runecrafting', pattern: /\brunes?\s*$|\b(talisman|tiara|pouch|essence)\b/i },
  { category: 'Potions', pattern: /\b(potion|brew|flask|antipoison|antifire)\b/i },
  { category: 'Food & Drink', pattern: /\b(shark|karambwan|lobster|tuna|salmon|trout|pie|bread|cake|stew|wine|beer|ale|jug|meat|bass|monkfish|anglerfish|manta ray|cooked)\b/i },
  { category: 'Herbs & Farming', pattern: /\b(herb|weed|seed|sapling|fruit|vegetable|compost|bush)\b/i },
  { category: 'Ores & Bars', pattern: /\b(ore|bar|coal|smithing)\b/i },
  { category: 'Logs & Woodcutting', pattern: /\blogs?\b/i },
  { category: 'Ammo & Arrows', pattern: /\b(arrow|bolt|dart|javelin|throwing|ammo)\b/i },
  { category: 'Jewellery', pattern: /\b(ring|amulet|necklace|bracelet)\b/i },
  { category: 'Weapons', pattern: /\b(sword|scimitar|dagger|axe|mace|spear|bow|crossbow|staff|wand|whip|halberd|hammer|claws|maul)\b/i },
  { category: 'Armour', pattern: /\b(helm|platebody|platelegs|plateskirt|chainbody|shield|boots|gloves|gauntlets|cape|cloak|robe|armour|armor|kiteshield)\b/i },
  { category: 'Fish (raw)', pattern: /\braw\b/i },
];

/** Best-effort category guess from an item's name. Falls back to "Other" — this is NOT official GE data. */
function deriveCategory(name) {
  const n = String(name || '');
  for (const rule of RULES) {
    if (rule.pattern.test(n)) return rule.category;
  }
  return 'Other';
}

function listCategories() {
  return [...new Set(RULES.map((r) => r.category)), 'Other'];
}

module.exports = { deriveCategory, listCategories };

import assert from "node:assert/strict";
import test from "node:test";

// The Foundry helpers the pure functions and their imports touch; Foundry defines Math.clamp and Array#filterJoin
globalThis.foundry = {utils: {debounce: fn => fn}};
globalThis._loc = key => key;
Math.clamp ??= (value, min, max) => Math.min(Math.max(value, min), max);
if ( !Array.prototype.filterJoin ) {
  Object.defineProperty(Array.prototype, "filterJoin", {
    value(separator) {
      return this.filter(part => part).join(separator);
    }
  });
}

const config = await import("../scripts/config.mjs");
const spells = await import("../scripts/spell-favorites.mjs");
const prepare = await import("../scripts/prepare.mjs");

const {MODULE_ID} = config;

/**
 * A minimal actor which answers getFlag for this module.
 * @param {object} flags
 * @param {object} [data]
 * @returns {object}
 */
function makeActor(flags, data={}) {
  return {...data, getFlag: (scope, key) => (scope === MODULE_ID ? flags[key] : undefined)};
}

/**
 * Install a localStorage stub on a fake window.
 * @param {Record<string, string>} [items]
 * @param {{failWrites?: boolean}} [options]
 * @returns {Map<string, string>}
 */
function stubStorage(items={}, {failWrites=false}={}) {
  const store = new Map(Object.entries(items));
  globalThis.window = {
    localStorage: {
      getItem: key => store.get(key) ?? null,
      setItem: (key, value) => {
        if ( failWrites ) throw new Error("QuotaExceededError");
        store.set(key, String(value));
      }
    }
  };
  return store;
}

/* -------------------------------------------- */
/*  config.mjs                                  */
/* -------------------------------------------- */

test("signClass marks the sign of a modifier", () => {
  assert.equal(config.signClass(-2), "neg");
  assert.equal(config.signClass(0), "zero");
  assert.equal(config.signClass(3), "pos");
});

test("cssColor reads Color instances and plain strings", () => {
  assert.equal(config.cssColor({css: "#ff0000"}), "#ff0000");
  assert.equal(config.cssColor("red"), "red");
  assert.equal(config.cssColor(undefined), undefined);
});

test("actorEntry prefers the UUID and falls back to the plain id", () => {
  const actor = {uuid: "Scene.s1.Token.t1.Actor.a1", id: "a1"};
  assert.equal(config.actorEntry({[actor.uuid]: "token", a1: "world"}, actor), "token");
  assert.equal(config.actorEntry({a1: "world"}, actor), "world");
  assert.equal(config.actorEntry({}, actor), undefined);
});

test("loadUIState fills missing buckets and survives broken storage", () => {
  const key = `${MODULE_ID}.ui`;
  stubStorage({[key]: "{not json"});
  assert.deepEqual(config.loadUIState(), {collapsed: {}, locked: {}, tabs: {}, quickbar: {}});

  stubStorage({[key]: JSON.stringify({tabs: {a1: "spells"}})});
  assert.deepEqual(config.loadUIState(), {tabs: {a1: "spells"}, collapsed: {}, locked: {}, quickbar: {}});
});

test("updateUIState persists the change and saveUIState ignores unavailable storage", () => {
  const store = stubStorage();
  config.updateUIState(state => state.locked.a1 = true);
  assert.equal(JSON.parse(store.get(`${MODULE_ID}.ui`)).locked.a1, true);

  stubStorage({}, {failWrites: true});
  assert.doesNotThrow(() => config.saveUIState({locked: {}}));
});

test("defaultBarPosition stacks bars upwards and stays on screen", () => {
  globalThis.window = {innerWidth: 1920, innerHeight: 1080};
  assert.deepEqual(config.defaultBarPosition(), {left: 540, top: 750});
  assert.deepEqual(config.defaultBarPosition(2), {left: 540, top: 420});
  globalThis.window = {innerWidth: 600, innerHeight: 300};
  assert.deepEqual(config.defaultBarPosition(5), {left: 80, top: 80});
});

/* -------------------------------------------- */
/*  spell-favorites.mjs                         */
/* -------------------------------------------- */

test("parseSpellId splits a composition and treats none as empty", () => {
  assert.deepEqual(spells.parseSpellId("spell.flame.ray"), {rune: "flame", gesture: "ray", inflection: ""});
  assert.deepEqual(spells.parseSpellId("spell.flame.ray.none"), {rune: "flame", gesture: "ray", inflection: ""});
  assert.deepEqual(spells.parseSpellId("spell.frost.touch.extended"),
    {rune: "frost", gesture: "touch", inflection: "extended"});
});

test("normalizeSpellId always returns the full form", () => {
  assert.equal(spells.normalizeSpellId("spell.flame.ray"), "spell.flame.ray.none");
  assert.equal(spells.normalizeSpellId("spell.flame.ray.none"), "spell.flame.ray.none");
  assert.equal(spells.normalizeSpellId("spell.flame"), "spell.flame.none.none");
});

test("spellKey is stable across short and full ids and keeps the damage type", () => {
  assert.equal(spells.spellKey({id: "spell.flame.ray"}), spells.spellKey({id: "spell.flame.ray.none"}));
  assert.equal(spells.spellKey({id: "spell.kinesis.ray", damageType: "piercing"}), "s:spell.kinesis.ray.none:piercing");
});

test("getSpellFavorites drops invalid entries and normalizes ids", () => {
  const actor = makeActor({spellFavorites: [
    {id: "spell.flame.ray"}, {id: "bogus"}, null, {id: 5}, {id: "spell.frost.touch.none", label: "Frost"}
  ]});
  assert.deepEqual(spells.getSpellFavorites(actor), [
    {id: "spell.flame.ray.none"},
    {id: "spell.frost.touch.none", label: "Frost"}
  ]);
  assert.deepEqual(spells.getSpellFavorites(makeActor({})), []);
  assert.deepEqual(spells.getSpellFavorites(null), []);
});

/* -------------------------------------------- */
/*  prepare.mjs                                 */
/* -------------------------------------------- */

test("prepareActivation sorts tags into cost chips, target, hands and extras", () => {
  const result = prepare.prepareActivation({
    ap: {label: "2A"},
    fp: {label: "1F", unmet: true},
    target: {label: "Single"},
    hands: "2H",
    range: {label: "10", tooltip: "Range"}
  });
  assert.deepEqual(result.cost, [
    {key: "ap", resource: "action", label: "2A", unmet: false, free: false, amount: 2},
    {key: "fp", resource: "focus", label: "1F", unmet: true, free: false, amount: 1}
  ]);
  assert.equal(result.target, "Single");
  assert.deepEqual(result.hands, {label: "2H", unmet: false});
  assert.deepEqual(result.extra, [{key: "range", label: "10", unmet: false, tooltip: "Range"}]);
  assert.equal(result.unmet, true);
  assert.equal(result.costData, "action:2 focus:1");
});

test("prepareActivation hides a free action cost only when something else is spent", () => {
  const mixed = prepare.prepareActivation({ap: "0A", fp: "1F"});
  assert.deepEqual(mixed.cost.map(c => c.key), ["fp"]);
  assert.equal(mixed.costData, "focus:1");

  const free = prepare.prepareActivation({ap: "0A"});
  assert.deepEqual(free.cost.map(c => [c.key, c.free]), [["ap", true]]);
  assert.equal(free.costData, "");
});

test("prepareActivation shows weapon-dependent costs without previewing them", () => {
  const result = prepare.prepareActivation({ap: "W"});
  assert.equal(result.cost.length, 1);
  assert.ok(Number.isNaN(result.cost[0].amount));
  assert.equal(result.costData, "");
});

test("costData encodes only positive numeric costs", () => {
  assert.equal(prepare.costData([
    {resource: "action", amount: 2}, {resource: "focus", amount: NaN}, {resource: "heroism", amount: 0}
  ]), "action:2");
});

test("tagFragments skips excluded, empty and non-text tags", () => {
  const fragments = prepare.tagFragments({
    a: "One", b: {label: "Two", unmet: true, tooltip: "t"}, c: "", d: null, e: {label: {}}, f: 3
  }, new Set(["a"]));
  assert.deepEqual(fragments, [
    {id: "b", label: "Two", unmet: true, tooltip: "t"},
    {id: "f", label: 3, unmet: false, tooltip: ""}
  ]);
});

test("itemActionIndex keeps the first action per item", () => {
  const index = prepare.itemActionIndex({actions: {
    strike: {item: {id: "i1"}}, other: {item: {id: "i1"}}, move: {}
  }});
  assert.deepEqual([...index], [["i1", "strike"]]);
});

test("orderFavorites follows the saved order, then sorts the rest by name", () => {
  const actor = makeActor({favoriteOrder: ["k:stealth", "a:strike"]});
  const rows = [
    {favKey: "a:strike", name: "Strike"},
    {favKey: "s:spell.frost.touch.none:", name: "Zeta"},
    {favKey: "k:stealth", name: "Stealth"},
    {favKey: "s:spell.flame.ray.none:", name: "Alpha"}
  ];
  assert.deepEqual(prepare.orderFavorites(actor, rows).map(r => r.name), ["Stealth", "Strike", "Alpha", "Zeta"]);
});

test("prepareQuickbarButtons extracts the badge numbers", () => {
  const [strike, move, skill] = prepare.prepareQuickbarButtons([
    {name: "Strike", cost: [
      {resource: "action", label: "2A", free: false, unmet: true},
      {resource: "focus", label: "1F", unmet: false}
    ]},
    {name: "Move", cost: [{resource: "action", label: "0A", free: true}]},
    {name: "Stealth"}
  ]);
  assert.deepEqual([strike.ap, strike.apUnmet, strike.fp, strike.fpUnmet, strike.costText], ["2", true, "1", false, "2A 1F"]);
  assert.deepEqual([move.ap, move.fp, move.costText], ["", "", "0A"]);
  assert.deepEqual([skill.ap, skill.fp, skill.costText], ["", "", ""]);
});

test("prepareActionChips marks the active filter", () => {
  const chips = prepare.prepareActionChips([{id: "spell", label: "Spells", icon: "fa-sparkles"}], "usable");
  assert.deepEqual(chips.map(c => [c.id, c.active]), [["", false], ["usable", true], ["spell", false]]);
  assert.equal(chips[2].iconOnly, true);
});

test("computeResources adds percentages and the pips Crucible renders", () => {
  globalThis.SYSTEM = {RESOURCES: {health: {label: "Health"}, action: {label: "Action"}, heroism: {label: "Heroism"}}};
  const resources = prepare.computeResources({system: {resources: {
    health: {value: 15, max: 20},
    action: {value: 8, max: 8},
    heroism: {value: 2, max: 3}
  }}});
  assert.equal(resources.health.pct, 75);
  assert.equal(resources.health.pips, undefined);
  assert.deepEqual(resources.action.pips.map(p => p.cssClass),
    ["full double", "full double", "full", "full", "full", "full"]);
  assert.deepEqual(resources.heroism.pips.map(p => p.cssClass), ["full", "full", ""]);
  delete globalThis.SYSTEM;
});

/* -------------------------------------------- */
/*  Combat order and self-test sample           */
/* -------------------------------------------- */

test("nextInRound finds the next combatant of this round only", () => {
  const turns = [{id: "a"}, {id: "b", isDefeated: true}, {id: "c"}];
  assert.equal(config.nextInRound(turns, 0).id, "b");
  assert.equal(config.nextInRound(turns, 0, true).id, "c");
  assert.equal(config.nextInRound(turns, 2), null, "the next round is rolled anew, so nobody is next");
  assert.equal(config.nextInRound(turns, null).id, "a");
  assert.equal(config.nextInRound([], 0), null);
});

test("sampleOf keeps short lists and draws a sample from long ones", async () => {
  const {sampleOf} = await import("../scripts/selftest.mjs");
  const list = [1, 2, 3, 4, 5, 6];
  assert.deepEqual(sampleOf(list, 10), list);
  assert.deepEqual(sampleOf(list, Infinity), list);
  const sample = sampleOf(list, 3, () => 0.5);
  assert.equal(sample.length, 3);
  assert.equal(new Set(sample).size, 3);
  assert.ok(sample.every(n => list.includes(n)));
  assert.deepEqual(list, [1, 2, 3, 4, 5, 6], "the source list stays untouched");
});

/* -------------------------------------------- */
/*  Inventory sections                          */
/* -------------------------------------------- */

/**
 * A minimal owned item.
 * @param {string} type
 * @param {object} [system]
 * @returns {object}
 */
function makeItem(type, system={}) {
  return {type, system: {equipped: true, ...system}};
}

test("shields default to the armor section, other items to the section of their type", () => {
  assert.equal(prepare.defaultSection(makeItem("weapon", {category: "shieldHeavy"})), "armor");
  assert.equal(prepare.defaultSection(makeItem("weapon", {category: "shieldLight"})), "armor");
  assert.equal(prepare.defaultSection(makeItem("weapon", {category: "talisman1"})), "weapon");
  assert.equal(prepare.defaultSection(makeItem("tool")), "toolbelt");
  assert.equal(prepare.defaultSection(makeItem("loot")), "backpack");
});

test("inventorySection follows the chosen section of weapons and leaves the rest to Crucible", () => {
  const shield = makeItem("weapon", {category: "shieldHeavy"});
  assert.equal(prepare.inventorySection(shield, "weapon"), "armor");
  assert.equal(prepare.inventorySection(shield, "backpack"), "backpack", "unequipped items stay in the backpack");
  assert.equal(prepare.inventorySection(shield, "weapon", "weapon"), "weapon");
  const grimoire = makeItem("weapon", {category: "talisman1"});
  assert.equal(prepare.inventorySection(grimoire, "weapon", "armor"), "armor");
  assert.equal(prepare.inventorySection(grimoire, "weapon", "toolbelt"), "weapon",
    "sections with slot counters are not offered");
  assert.equal(prepare.inventorySection(makeItem("armor"), "armor", "weapon"), "armor");
  assert.equal(prepare.inventorySection(undefined, "toolbelt"), "toolbelt");
});

test("inventoryChoices reads the chosen sections from the actor", () => {
  const actor = makeActor({[config.FLAGS.inventorySections]: [["a", "armor"], ["b", "weapon"]]});
  assert.deepEqual([...prepare.inventoryChoices(actor)], [["a", "armor"], ["b", "weapon"]]);
  assert.equal(prepare.inventoryChoices(makeActor({})).size, 0);
  assert.equal(prepare.inventoryChoices(makeActor({[config.FLAGS.inventorySections]: {a: "armor"}})).size, 0,
    "anything but a list of pairs is ignored");
});

test("canDropItem allows weapons in hand only", () => {
  const weapon = (system, properties = []) => ({type: "weapon", system: {equipped: true, dropped: false, properties: new Set(properties), ...system}});
  assert.equal(prepare.canDropItem(weapon({})), true);
  assert.equal(prepare.canDropItem(weapon({category: "shieldLight"})), true, "shields are weapons in Crucible");
  assert.equal(prepare.canDropItem(weapon({equipped: false})), false, "a stowed weapon is not in hand");
  assert.equal(prepare.canDropItem(weapon({dropped: true, equipped: false})), false, "it lies on the ground already");
  assert.equal(prepare.canDropItem(weapon({}, ["natural"])), false, "claws cannot be dropped");
  for ( const type of ["armor", "accessory", "tool", "consumable", "loot"] ) {
    assert.equal(prepare.canDropItem({type, system: {equipped: true, properties: new Set()}}), false, type);
  }
  assert.equal(prepare.canDropItem(undefined), false);
});

test("prepareEquipped marks what can be dropped and lists the weapons on the ground", () => {
  const item = (id, system, type = "weapon") => ({id, uuid: `Actor.a.Item.${id}`, name: id, type, img: `${id}.webp`, system: {properties: new Set(), ...system}});
  const actor = {items: [item("sword", {equipped: true}), item("bow", {dropped: true, equipped: false}), item("axe", {equipped: false}), item("mail", {equipped: true}, "armor")]};
  const rows = prepare.prepareEquipped(actor, [
    {name: "sword", type: "weapon", uuid: "Actor.a.Item.sword", tags: ["5 damage", undefined]},
    {name: "Unarmed", type: "weapon", tags: []},
    {name: "mail", type: "armor", uuid: "Actor.a.Item.mail", tags: ["10"]}
  ]);
  assert.deepEqual(rows.map(r => [r.name, r.itemId, r.canDrop, r.dropped]),
    [["sword", "sword", true, false], ["Unarmed", null, false, false], ["mail", "mail", false, false], ["bow", "bow", false, true]]);
  assert.deepEqual(rows[0].tags, ["5 damage"]);
  assert.deepEqual(prepare.prepareEquipped({items: []}, undefined), []);
});

test("itemFavoriteMode drops, picks up and draws weapons, uses actions and puts on armor", () => {
  const item = (type, system = {}, properties = []) => ({type, system: {properties: new Set(properties), ...system}});
  assert.equal(prepare.itemFavoriteMode(item("weapon", {equipped: true, category: "shieldHeavy"})), "drop", "a shield in hand is dropped");
  assert.equal(prepare.itemFavoriteMode(item("weapon", {equipped: false, dropped: true})), "pickUp", "on the ground it is picked up");
  assert.equal(prepare.itemFavoriteMode(item("weapon", {equipped: false})), "equip", "a stowed weapon is drawn");
  assert.equal(prepare.itemFavoriteMode(item("weapon", {equipped: true}, ["natural"])), "details", "claws stay where they are");
  assert.equal(prepare.itemFavoriteMode(item("weapon", {equipped: true}), "drink"), "drop", "a weapon is dropped even with an action");
  assert.equal(prepare.itemFavoriteMode(item("consumable", {quantity: 2, equipped: true}), "drink"), "use", "a potion in the toolbelt is drunk");
  assert.equal(prepare.itemFavoriteMode(item("consumable", {equipped: false, actions: [{id: "drink"}]})), "equip",
    "a stowed potion goes into the toolbelt first, Crucible grants its action only there");
  assert.equal(prepare.itemFavoriteMode(item("consumable", {equipped: false, actions: []})), "details", "without an action it is only shown");
  assert.equal(prepare.itemFavoriteMode(item("talent"), "talentAction"), "use");
  assert.equal(prepare.itemFavoriteMode(item("armor", {equipped: true})), "unequip");
  assert.equal(prepare.itemFavoriteMode(item("accessory", {equipped: false})), "equip");
  assert.equal(prepare.itemFavoriteMode(item("loot")), "details");
  assert.equal(prepare.itemFavoriteMode(item("talent")), "details", "a passive talent shows its card");
  assert.equal(prepare.itemFavoriteMode(undefined), "details");
});

test("toggleFavoriteItem adds, removes and forgets items the actor no longer owns", () => {
  const owned = new Set(["shield", "potion"]);
  const owns = id => owned.has(id);
  assert.deepEqual(prepare.toggleFavoriteItem(undefined, "shield", owns), ["shield"]);
  assert.deepEqual(prepare.toggleFavoriteItem(["shield"], "potion", owns), ["shield", "potion"]);
  assert.deepEqual(prepare.toggleFavoriteItem(["shield", "potion"], "shield", owns), ["potion"]);
  assert.deepEqual(prepare.toggleFavoriteItem(["gone", "shield"], "potion", owns), ["shield", "potion"], "lost items are dropped");
  assert.deepEqual(prepare.toggleFavoriteItem([], "gone", owns), [], "an item the actor does not own is not added");
  assert.deepEqual(prepare.toggleFavoriteItem("shield", "potion", owns), ["potion"], "anything but a list starts fresh");
});

test("favorite items are marked in the equipment list", () => {
  const item = (id, system) => ({id, uuid: `Actor.a.Item.${id}`, name: id, type: "weapon", img: `${id}.webp`, system: {properties: new Set(), ...system}});
  const actor = makeActor({[config.FLAGS.favoriteItems]: ["shield", "bow"]},
    {items: [item("shield", {equipped: true}), item("sword", {equipped: true}), item("bow", {dropped: true, equipped: false})]});
  assert.deepEqual([...prepare.favoriteItemIds(actor)], ["shield", "bow"]);
  assert.equal(prepare.favoriteItemIds(makeActor({[config.FLAGS.favoriteItems]: "x"})).size, 0);
  const rows = prepare.prepareEquipped(actor, [
    {name: "shield", type: "weapon", uuid: "Actor.a.Item.shield", tags: []},
    {name: "sword", type: "weapon", uuid: "Actor.a.Item.sword", tags: []}
  ]);
  assert.deepEqual(rows.map(r => [r.name, r.favorite]), [["shield", true], ["sword", false], ["bow", true]]);
});

test("inventoryMove equips if needed and remembers only sections other than the default", () => {
  const shield = makeItem("weapon", {category: "shieldHeavy"});
  assert.deepEqual(prepare.inventoryMove(shield, "armor"), {equip: false, choice: null});
  assert.deepEqual(prepare.inventoryMove(shield, "weapon"), {equip: false, choice: "weapon"});
  const stowed = makeItem("weapon", {category: "shieldHeavy", equipped: false});
  assert.deepEqual(prepare.inventoryMove(stowed, "armor"), {equip: true, choice: null});
  assert.equal(prepare.inventoryMove(shield, "backpack"), null, "Crucible stows items itself");
  assert.equal(prepare.inventoryMove(shield, "accessory"), null);
  assert.equal(prepare.inventoryMove(makeItem("armor"), "weapon"), null);
});

test("acceptsInventoryDrop allows the backpack, the type's section and the weapon places", () => {
  const sword = makeItem("weapon", {category: "simple1"});
  assert.ok(prepare.acceptsInventoryDrop(sword, "backpack"));
  assert.ok(prepare.acceptsInventoryDrop(sword, "weapon"));
  assert.ok(prepare.acceptsInventoryDrop(sword, "armor"));
  assert.ok(!prepare.acceptsInventoryDrop(sword, "toolbelt"));
  assert.ok(prepare.acceptsInventoryDrop(makeItem("consumable"), "toolbelt"));
  assert.ok(!prepare.acceptsInventoryDrop(makeItem("armor"), "weapon"));
});

test("groupInventory moves entries behind the entries a section already holds", () => {
  const inventory = {
    weapon: {items: [{id: "grimoire"}, {id: "shield"}]},
    armor: {items: [{id: "mail"}]},
    backpack: {items: [{id: "rope"}]}
  };
  const target = {shield: "armor", rope: "nowhere"};
  const groups = prepare.groupInventory(inventory, (d, id) => target[d.id] ?? id);
  assert.deepEqual(groups.weapon.map(d => d.id), ["grimoire"]);
  assert.deepEqual(groups.armor.map(d => d.id), ["mail", "shield"]);
  assert.deepEqual(groups.backpack.map(d => d.id), ["rope"], "unknown sections keep the entry where it was");
});

test("inventoryColumns adds the block column before the weight when a row has a block value", () => {
  assert.deepEqual(prepare.inventoryColumns("armor", [{tags: {}}]), ["armor", "dodge", "weight"]);
  assert.deepEqual(prepare.inventoryColumns("armor", [{tags: {}}, {tags: {block: "Block 3"}}]),
    ["armor", "dodge", "block", "weight"]);
  assert.deepEqual(prepare.inventoryColumns("weapon", [{tags: {block: "Block 1"}}]), ["damage", "range", "weight"]);
  assert.deepEqual(prepare.inventoryColumns("unknown", []), ["quantity", "weight"]);
});

/* -------------------------------------------- */
/*  Defense tooltip and character creation      */
/* -------------------------------------------- */

test("physicalTooltip lists every part with its share", () => {
  const html = prepare.physicalTooltip("Physical", 20, [
    {id: "armor", label: "Armor", value: 10, pct: 50}, {id: "dodge", label: "Dodge", value: 5, pct: 25},
    {id: "parry", label: "Parry", value: 1, pct: 5}, {id: "block", label: "Block", value: 4, pct: 20}
  ]);
  assert.match(html, /^<strong>Physical 20<\/strong><ol class="fo-def-parts">/);
  assert.equal(html.match(/<li /g).length, 4);
  assert.match(html, /<li class="block"><i><\/i><span>Block<\/span><b>4<\/b><em>20%<\/em><\/li>/);
});

test("inCharacterCreation recognizes Crucible's creation sheet on heroes only", async () => {
  globalThis.crucible = {CONFIG: {heroCreationSheet: {name: "HeroCreationSheet"}}};
  const {inCharacterCreation} = await import("../scripts/sheet-choice.mjs");
  const actor = (type, sheetClass) => ({type,
    getFlag: (scope, key) => (((scope === "core") && (key === "sheetClass")) ? sheetClass : undefined)});
  assert.ok(inCharacterCreation(actor("hero", "crucible.HeroCreationSheet")));
  assert.ok(!inCharacterCreation(actor("hero", "")), "creation clears the sheet when it is done");
  assert.ok(!inCharacterCreation(actor("hero", undefined)));
  assert.ok(!inCharacterCreation(actor("adversary", "crucible.HeroCreationSheet")));
  delete globalThis.crucible;
});

test("runeDamageChoices reads the choices Crucible 0.12 puts on a rune and keeps the 0.11 physical rune", () => {
  assert.deepEqual(spells.runeDamageChoices({damageType: "poison", damageTypes: ["poison", "restoration"]}), ["poison", "restoration"],
    "a restorative rune heals or harms");
  assert.deepEqual(spells.runeDamageChoices({damageType: "bludgeoning", damageTypes: ["bludgeoning", "piercing", "slashing"]}),
    ["bludgeoning", "piercing", "slashing"], "Kinesis on 0.12");
  assert.deepEqual(spells.runeDamageChoices({damageType: "physical"}), ["bludgeoning", "piercing", "slashing"], "Kinesis on 0.11");
  assert.deepEqual(spells.runeDamageChoices({damageType: "fire", damageTypes: ["fire"]}), [], "a single type is no choice");
  assert.deepEqual(spells.runeDamageChoices(undefined), []);
});

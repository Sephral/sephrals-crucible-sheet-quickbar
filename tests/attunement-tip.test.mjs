import assert from "node:assert/strict";
import test from "node:test";

const {__test__: {splitRanks, inlineHtml, attunementTipHtml, escapeText}} = await import("../scripts/attunement-tip.mjs");

// Made-up rank texts in the shape of a talent description; no text of the purchased content
const DESCRIPTION = "<p>Intro with @UUID[JournalEntry.a.JournalEntryPage.b]{a page}.</p><p>More intro.</p><ul>"
  + "<li><p><strong>Rank 1</strong>: You resist <strong>Mist</strong> damage.</p></li>"
  + "<li><p><strong>Rank 2</strong>: You unlock the @Action[Compendium.x.y.Item.z fogStep] action.</p></li>"
  + "<li><p><strong>Rank 3</strong>: Your Stride grows.</p></li>"
  + "<li><p>No rank label here</p></li>"
  + "<li><p><strong>Rank 3</strong>: a second rank 3 is ignored</p></li>"
  + "<li><p><b>Rang 5</b> : Du wirst <enriched-content class=\"rule action\" data-action-id=\"x\">Nebelwand</enriched-content> los.</p></li>"
  + "<li><p><strong>Rank 4</strong>: An <a class=\"content-link\" data-uuid=\"u\"><i class=\"fa-solid fa-book\"></i>inflection</a> for @Condition[weakened] foes.</p></li>"
  + "</ul>";

const LABELS = {rank: "Rank", active: "Active", inactive: "Not active", onlyActive: "Only while active.", notYet: "Rank 1 at {points} points."};

test("splitRanks finds each rank once, in order, in any language", () => {
  const ranks = splitRanks(DESCRIPTION);
  assert.deepEqual(ranks.map(r => r.rank), [1, 2, 3, 4, 5]);
  assert.match(ranks[0].html, /^You resist <strong>Mist<\/strong> damage\./);
  assert.ok(!ranks[2].html.includes("second"));
  assert.deepEqual(splitRanks(""), []);
  assert.deepEqual(splitRanks("<p>no list</p>"), []);
});

test("inlineHtml keeps emphasis, names references and drops other tags", () => {
  const [r1, r2, , r4, r5] = splitRanks(DESCRIPTION).map(r => r.html);
  assert.equal(inlineHtml(r1), "You resist <strong>Mist</strong> damage.");
  assert.equal(inlineHtml(r2, {actionName: id => (id === "fogStep" ? "Fog Step" : undefined)}),
    "You unlock the <strong>Fog Step</strong> action.");
  assert.equal(inlineHtml(r2, {actionName: () => "A & B"}), "You unlock the <strong>A &amp; B</strong> action.");
  assert.equal(inlineHtml(r2),"You unlock the <strong>fog Step</strong> action.");
  assert.equal(inlineHtml(r4), "An <strong>inflection</strong> for <strong>weakened</strong> foes.");
  assert.equal(inlineHtml(r5), "Du wirst <strong>Nebelwand</strong> los.");
  assert.equal(inlineHtml("<p>a</p><p>b <em>c</em> <span class=\"x\">d</span></p>"), "a b <em>c</em> d");
  assert.equal(inlineHtml("<p>@UUID[JournalEntry.a]{Label &amp; more}</p>"), "<strong>Label &amp; more</strong>");
  assert.ok(!inlineHtml("<script>alert(1)</script>x").includes("<script"));
});

test("attunementTipHtml marks reached ranks and adds the note for inactive and unattuned rows", () => {
  const ranks = [1, 2, 3].map(rank => ({rank, html: `text ${rank}`}));
  const active = attunementTipHtml({name: "Mist", rank: 2, active: true, color: "#336699", ranks}, LABELS);
  assert.match(active, /^<div class="fo-at active" style="--c: #336699">/);
  assert.match(active, /<span>Rank 2 · Active<\/span>/);
  assert.equal((active.match(/class="reached"/g) ?? []).length, 2);
  assert.equal((active.match(/class="locked"/g) ?? []).length, 1);
  assert.ok(!active.includes("fo-at-note"));

  const inactive = attunementTipHtml({name: "Mist", rank: 1, active: false, ranks}, LABELS);
  assert.match(inactive, /Rank 1 · Not active/);
  assert.match(inactive, /<p class="fo-at-note">Only while active\.<\/p>/);
  assert.ok(!inactive.includes("style="));

  const none = attunementTipHtml({name: "Mist", rank: 0, end: 3}, LABELS);
  assert.match(none, /<span>Rank 0<\/span>/);
  assert.match(none, /Rank 1 at 3 points\./);
  assert.ok(!none.includes("fo-at-ranks"));
});

test("attunementTipHtml escapes the name and refuses odd colors", () => {
  const html = attunementTipHtml({name: "<b>x</b>", rank: 1, active: true, color: "red;background:url(x)"}, LABELS);
  assert.ok(html.includes("&lt;b&gt;x&lt;/b&gt;"));
  assert.ok(!html.includes("style="));
  assert.equal(escapeText("a\"b'c"), "a&quot;b&#39;c");
});

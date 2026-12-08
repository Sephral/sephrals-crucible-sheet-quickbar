/**
 * Tooltip of an Ember attunement on the hero sheet: what each rank grants. The text is Ember's own, read at hover time
 * from the attunement's talent in Ember's character options pack and enriched like every rules text (so a translation
 * which swaps texts on enrichment shows here too). The module only splits it into ranks and marks the ranks the hero
 * has reached. Nothing of Ember's text is part of this module.
 */

/** One list item of the talent description. */
const LIST_ITEM = /<li\b[^>]*>([\s\S]*?)<\/li>/gi;

/** The bold rank label an item starts with, in any language: "<p><strong>Rank 2</strong>: ..." */
const RANK_HEAD = /^\s*(?:<p\b[^>]*>\s*)?<(strong|b)\b[^>]*>[^<\d]*(\d+)[^<]*<\/\1>\s*[:：.]?\s*/i;

/** A CSS color the tooltip may carry in its style attribute. */
const SAFE_COLOR = /^[#\w(),.%\s-]+$/;

/**
 * Escape text for HTML.
 * @param {string} text
 * @returns {string}
 */
export function escapeText(text) {
  const map = {"&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"};
  return String(text ?? "").replace(/[&<>"']/g, c => map[c]);
}

/**
 * "abyssMarkUnmaking" -> "abyss Mark Unmaking": the last resort for a reference nobody could resolve.
 * @param {string} id
 * @returns {string}
 */
function humanize(id) {
  return String(id ?? "").replace(/([a-z])([A-Z])/g, "$1 $2");
}

/**
 * Split an attunement talent description into its rank items.
 * @param {string} html    The (enriched) description
 * @returns {{rank: number, html: string}[]}   Sorted by rank, each rank once
 */
export function splitRanks(html) {
  const ranks = [];
  for ( const [, inner] of String(html ?? "").matchAll(LIST_ITEM) ) {
    const head = inner.match(RANK_HEAD);
    if ( !head ) continue;
    const rank = Number(head[2]);
    if ( !Number.isInteger(rank) || (rank < 1) || ranks.some(r => r.rank === rank) ) continue;
    ranks.push({rank, html: inner.slice(head[0].length)});
  }
  return ranks.sort((a, b) => a.rank - b.rank);
}

/**
 * Reduce a piece of rules HTML to one line of text with emphasis: links and enriched references become bold names,
 * icons and every other tag go, references nobody resolved show their label or name.
 * @param {string} fragment
 * @param {object} [options]
 * @param {(id: string) => string|undefined} [options.actionName]   Name of an action of the talent
 * @returns {string}
 */
export function inlineHtml(fragment, {actionName}={}) {
  const OPEN = "\u0001";
  const CLOSE = "\u0002";
  const strong = text => `${OPEN}strong${CLOSE}${text}${OPEN}/strong${CLOSE}`;
  let html = String(fragment ?? "").replace(/[\u0001\u0002]/g, "");
  html = html.replace(/<i\b[^>]*>\s*<\/i>/gi, "");
  html = html.replace(/<(a|enriched-content)\b[^>]*>([\s\S]*?)<\/\1>/gi, (m, tag, inner) => strong(inner.replace(/<[^>]*>/g, "").trim()));
  // Labels and ids come from the HTML source and are HTML already, an action name is plain text
  html = html.replace(/@\w+\[[^\]]*\]\{([^}]*)\}/g, (m, label) => strong(label));
  html = html.replace(/@Action\[(?:\S+\s+)?([^\]\s]+)\]/g, (m, id) => {
    const name = actionName?.(id);
    return strong(name ? escapeText(name) : humanize(id));
  });
  html = html.replace(/@\w+\[(?:\S+\s+)?([^\]\s]+)\]/g, (m, id) => strong(humanize(id)));
  html = html.replace(/<\/p>\s*<p\b[^>]*>/gi, " ");
  html = html.replace(/<(\/?)(strong|b|em)\b[^>]*>/gi, (m, close, tag) => {
    const name = tag.toLowerCase() === "em" ? "em" : "strong";
    return `${OPEN}${close}${name}${CLOSE}`;
  });
  html = html.replace(/<[^>]*>/g, "");
  html = html.replaceAll(OPEN, "<").replaceAll(CLOSE, ">");
  return html.replace(/\s+/g, " ").trim();
}

/**
 * The tooltip of one attunement row.
 * @param {object} row
 * @param {string} row.name
 * @param {number} row.rank          The effective rank (blessings included)
 * @param {boolean} row.active       Is it the hero's active attunement?
 * @param {string} [row.color]       CSS color of the attunement
 * @param {number} [row.end]         Points the next rank needs (for rank 0)
 * @param {{rank: number, html: string}[]} [row.ranks]   What each rank grants, as inline HTML
 * @param {object} labels            {rank, active, inactive, onlyActive, notYet}
 * @returns {string}
 */
export function attunementTipHtml({name, rank=0, active=false, color="", end=0, ranks=[]}, labels) {
  const style = color && SAFE_COLOR.test(color) ? ` style="--c: ${color}"` : "";
  const state = rank > 0 ? ` · ${escapeText(active ? labels.active : labels.inactive)}` : "";
  const head = `<header class="fo-at-head"><strong>${escapeText(name)}</strong>`
    + `<span>${escapeText(labels.rank)} ${rank}${state}</span></header>`;
  const rows = ranks.map(r => `<li class="${r.rank <= rank ? "reached" : "locked"}"><b>${r.rank}</b><span>${r.html}</span></li>`);
  const list = rows.length ? `<ol class="fo-at-ranks">${rows.join("")}</ol>` : "";
  let note = "";
  if ( rank < 1 ) note = labels.notYet.replace("{points}", String(end));
  else if ( !active ) note = labels.onlyActive;
  const foot = note ? `<p class="fo-at-note">${escapeText(note)}</p>` : "";
  return `<div class="fo-at${active ? " active" : ""}"${style}>${head}${list}${foot}</div>`;
}

/**
 * Labels of the tooltip in the current language.
 * @returns {object}
 */
export function tipLabels() {
  return {
    rank: _loc("EMBER.ATTUNEMENT.Rank"),
    active: _loc("FOLIO.Active"),
    inactive: _loc("FOLIO.ATTUNE.Inactive"),
    onlyActive: _loc("FOLIO.ATTUNE.OnlyActive"),
    notYet: _loc("FOLIO.ATTUNE.NotYet")
  };
}

/**
 * The talent which carries the rank texts of an attunement.
 * @param {string} identifier    e.g. "emberAbyss"
 * @returns {Promise<Item|null>}
 */
export async function attunementTalent(identifier) {
  const consts = globalThis.ember?.CONST;
  const talentId = consts?.ATTUNEMENT_TALENT_IDENTIFIERS?.[identifier];
  const pack = talentId ? game.packs.get(consts.CHARACTER_OPTIONS_PACK) : null;
  if ( !pack ) return null;
  try {
    return (await pack.getDocument(talentId)) ?? null;
  } catch(err) {
    return null;
  }
}

/**
 * Build the full tooltip of an attunement row: header, the rank texts of its talent and the note.
 * @param {object} row    {identifier, name, rank, active, color, end}
 * @returns {Promise<string|null>}   null when the talent or its rank list is missing
 */
export async function loadAttunementTip(row) {
  const item = await attunementTalent(row.identifier);
  const description = item?.system?.description;
  if ( typeof description !== "string" || !description ) return null;
  const enriched = await CONFIG.ux.TextEditor.enrichHTML(description, {relativeTo: item});
  const actions = Array.from(item.actions ?? item.system.actions ?? []);
  const actionName = id => actions.find(a => a.id === id)?.name;
  const ranks = splitRanks(enriched).map(r => ({rank: r.rank, html: inlineHtml(r.html, {actionName})}));
  if ( !ranks.length ) return null;
  return attunementTipHtml({...row, ranks}, tipLabels());
}

export const __test__ = {escapeText, splitRanks, inlineHtml, attunementTipHtml};

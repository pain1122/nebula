// Renders a private, offline review artifact. No product route, API or publication.
import { readFile, writeFile } from 'node:fs/promises';
import { parseFragment } from '../../../frontend/node_modules/parse5/dist/index.js';
import { randomBytes } from 'node:crypto';

const [input, output] = process.argv.slice(2);
if (!input || !output) throw Error('Supply normalized preview result JSON and a new HTML output path.');
const raw = await readFile(input, 'utf8');
if (Buffer.byteLength(raw) > 8 * 1024 * 1024) throw Error('Preview package exceeds its bound.');
const data = JSON.parse(raw);
if (data.scope !== 'private_software_preview_no_activation_no_persistence' || !Array.isArray(data.articles)
  || data.articles.length > 50 || data.source_plan.activation_eligible !== false) throw Error('Not a private preview package.');
const escape = s => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const tags = new Set(['p', 'br', 'strong', 'em', 'b', 'i', 'u', 'ul', 'ol', 'li', 'blockquote', 'h2', 'h3', 'h4', 'a']);
function safeBody(html) {
  if (typeof html !== 'string' || html.length > 250000 || Buffer.byteLength(html) > 1000000) throw Error('Preview body exceeds bound.');
  let nodes = 0;
  function visit(node, depth = 0) {
    if (++nodes > 100000 || depth > 128) throw Error('Preview DOM exceeds bound.');
    if (node.nodeName === '#text') return escape(node.value);
    if (node.nodeName === '#document-fragment') return node.childNodes.map(n => visit(n, depth + 1)).join('');
    if (!tags.has(node.nodeName)) throw Error('Unexpected active/unsupported preview element.');
    // External links remain visible text in this offline review artifact.
    if (node.nodeName === 'a') return node.childNodes.map(n => visit(n, depth + 1)).join('');
    if (node.attrs.length) throw Error('Unexpected preview attributes.');
    if (node.nodeName === 'br') return '<br>';
    return `<${node.nodeName}>${node.childNodes.map(n => visit(n, depth + 1)).join('')}</${node.nodeName}>`;
  }
  return visit(parseFragment(html));
}
const nonce = randomBytes(18).toString('base64');
const caseData = data.scenarios.map(s => ({ name: s.case, ids: s.source_article_ids, reasons: s.reasons }));
const serialized = JSON.stringify(caseData).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e').replaceAll('&', '\\u0026');
const options = data.scenarios.map((s, i) => `<option value="${i}">${escape(s.case)} (${s.source_article_ids.length} articles)</option>`).join('');
const summaries = data.source_plan.groups.map(g => `<tr><td>${escape(g.source_group)}</td><td>${escape(g.source_article_ids.join(', '))}</td><td>${escape(g.status)}</td></tr>`).join('');
const articles = data.articles.map(a => {
  if (!Number.isSafeInteger(a.source_id) || a.publication_authorized !== false || a.content_language !== 'fa') throw Error('Invalid preview identity/language/authority.');
  return `<details data-article="${a.source_id}" lang="fa" dir="rtl"><summary>${escape(a.title)} <bdi>#${a.source_id}</bdi></summary>
    <p dir="ltr" class="note">${a.utf16_units} UTF16 units / ${a.utf8_bytes} UTF8 bytes. ${a.fits_current_writer_bounds ? 'Within current writer limits.' : 'Larger editor/writer bounds required before import.'}</p>
    ${a.unresolved_shortcodes.length ? '<p class="note" dir="ltr">Source flipbook/slider shortcodes remain unresolved; they are plain text, not executed controls.</p>' : ''}
    <article>${safeBody(a.body_html)}</article></details>`;
}).join('\n');
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer"><title>WordPress full article and recommendation review</title>
<style>body{font:16px/1.7 system-ui,sans-serif;margin:24px auto;padding:0 16px;max-width:1100px;color:#20242b;background:#fafbfc}header,section,details{background:white;border:1px solid #dfe4ea;border-radius:8px;padding:16px;margin:16px 0}select{max-width:100%;padding:10px;font:inherit}summary{cursor:pointer;font-weight:700;font-size:1.15rem}article{overflow-wrap:anywhere;font-size:1.1rem;line-height:2.1}table{border-collapse:collapse;width:100%;table-layout:fixed}td,th{text-align:left;border-bottom:1px solid #ddd;padding:8px;overflow-wrap:anywhere}.note{color:#535d6a;font-size:.9rem}details[hidden]{display:none}pre{white-space:pre-wrap}</style>
<header><h1>Full article preview and recommendation mapping</h1><p>Private software review only. Open an article below to read its full text before publishing. No thumbnails, live patient data, imported drafts, publication or clinical activation.</p>
<p class="note">Matching scenarios use invented 30-day freshness only to test software. The actual source policy remains unresolved where shown. Images and source flipbook/slider features are not active in these text previews.</p></header>
<section><h2>Synthetic matching examples</h2><label>Scenario <select id="scenario"><option value="all">All 11 articles</option>${options}</select></label><p id="selection">Showing all source content, including the unresolved pregnancy target.</p><pre id="reasons"></pre></section>
<section><h2>Actual source mapping status</h2><table><thead><tr><th>Source list</th><th>Source article IDs</th><th>Mapping state</th></tr></thead><tbody>${summaries}</tbody></table></section>
<main>${articles}</main>
<script nonce="${nonce}">const cases=${serialized};document.getElementById('scenario').addEventListener('change',e=>{const selected=e.target.value==='all'?null:cases[Number(e.target.value)];document.querySelectorAll('[data-article]').forEach(node=>{node.hidden=selected!==null&&!selected.ids.includes(Number(node.dataset.article));node.open=false});document.getElementById('selection').textContent=selected?selected.ids.length+' matching articles in this synthetic case.':'Showing all source content, including the unresolved pregnancy target.';document.getElementById('reasons').textContent=selected?JSON.stringify(selected.reasons,null,2):''});</script></html>`;
await writeFile(output, html, { flag: 'wx', mode: 0o600 });
console.log(JSON.stringify({ rendered_full_articles: data.articles.length, synthetic_scenarios: caseData.length, output, external_resources: 0 }));

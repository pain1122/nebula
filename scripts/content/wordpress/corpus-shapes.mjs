import { parseFragment } from "../../../frontend/node_modules/parse5/dist/index.js";
import { convertBody, sourceTime } from "./pilot.mjs";

const invisible = new Set(["script", "style", "noscript", "template", "head"]);
const arabicLetter = /(?=\p{Script=Arabic})\p{L}/u;
const controlByte = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/;
const headings = /^h[1-6]$/;
const shortcodeName = /^\[\/?([a-z0-9_-]+)/i;

export const meaningful = (text) => /[^\s\p{Z}\p{Cf}]/u.test(text);
export const slug = (kind, id, source) =>
  /^[a-z0-9][a-z0-9-]{1,158}[a-z0-9]$/.test(source) ? source : `wp-${kind}-${id}`;

export function htmlShape(html) {
  const nodes = [[parseFragment(html), 0]];
  const text = [],
    tags = new Map(),
    links = [];
  let count = 0,
    blockMarkers = 0,
    ownParagraphBreaks = false;
  while (nodes.length) {
    const [node, depth] = nodes.pop();
    if (++count > 100000 || depth > 128) throw Error("DOM exceeds bound.");
    const name = node.nodeName;
    if (name === "#text") {
      text.push(node.value);
      if (depth === 1 && /\r?\n[ \t]*\r?\n/.test(node.value) && meaningful(node.value))
        ownParagraphBreaks = true;
    }
    if (name === "#comment" && /^\s*wp:/i.test(node.data)) blockMarkers++;
    if (node.tagName) tags.set(name, (tags.get(name) ?? 0) + 1);
    if (name === "a") links.push(node.attrs.find((a) => a.name === "href")?.value ?? "");
    if (invisible.has(name)) continue;
    const children = node.childNodes ?? [];
    for (let i = children.length - 1; i >= 0; i--) nodes.push([children[i], depth + 1]);
  }
  return {
    text: text.join(""),
    tags,
    links,
    blockMarkers,
    ownParagraphBreaks,
    headings: [...tags]
      .filter(([name]) => headings.test(name))
      .reduce((n, [, count]) => n + count, 0),
    lists: (tags.get("ul") ?? 0) + (tags.get("ol") ?? 0),
    paragraphs: tags.get("p") ?? 0,
  };
}

export function scanBody(post, profile, limits) {
  const raw = post.post_content;
  const source = htmlShape(raw);
  const converted = convertBody(raw, profile.source_origin);
  const draft = htmlShape(converted.html);
  const flags = new Set();
  if (!meaningful(raw)) flags.add("empty_source_body");
  if (!meaningful(draft.text)) flags.add("empty_converted_text");
  if (!converted.text_retained) flags.add("visible_text_loss");
  if (
    converted.html.length > limits.body_utf16_units ||
    Buffer.byteLength(converted.html) > limits.body_utf8_bytes
  )
    flags.add("body_over_current_limit");
  if (controlByte.test(converted.html)) flags.add("body_control_byte");
  if (
    !meaningful(post.post_title) ||
    [...post.post_title].length > 200 ||
    controlByte.test(post.post_title)
  )
    flags.add("title_outside_contract");
  if (!sourceTime(post.post_modified_gmt)) flags.add("missing_modified_gmt");
  if (!arabicLetter.test(post.post_title)) flags.add("no_arabic_script_title");
  if (!arabicLetter.test(source.text)) flags.add("no_arabic_script_body");
  if (arabicLetter.test(post.post_title) && arabicLetter.test(source.text))
    flags.add("arabic_script_in_both");
  if (source.tags.size === 0 && meaningful(source.text)) flags.add("text_without_html_elements");
  if (source.ownParagraphBreaks && source.paragraphs === 0) flags.add("unwrapped_paragraph_breaks");
  if (source.blockMarkers) flags.add("wordpress_block_comments");
  if (source.headings) flags.add("headings");
  if (source.lists) flags.add("lists");
  if (converted.links.length) flags.add("retained_link");
  if (source.links.some((href) => href.trim().startsWith("#")))
    flags.add("fragment_or_placeholder_link");
  if (converted.removed.unsafe_link) flags.add("stripped_link_target");
  if (converted.images.length) flags.add("inline_image");
  if (converted.shortcodes.length) flags.add("bracket_token");
  if (Object.keys(converted.unsupported).length) flags.add("unsupported_markup");
  for (const tag of ["table", "button", "iframe", "video", "audio", "figcaption"])
    if (source.tags.has(tag)) flags.add(`element_${tag}`);
  return {
    flags,
    raw_utf16: raw.length,
    converted_utf16: converted.html.length,
    converted_utf8: Buffer.byteLength(converted.html),
    shortcode_names: [
      ...new Set(converted.shortcodes.map((token) => shortcodeName.exec(token)[1].toLowerCase())),
    ].sort(),
  };
}

export function builderWidgets(value) {
  const pending = JSON.parse(value);
  if (!Array.isArray(pending)) throw Error("Expected Elementor root array.");
  const nodes = [...pending];
  const widgets = new Map();
  let count = 0;
  while (nodes.length) {
    const node = nodes.pop();
    if (++count > 100000 || !node || !Array.isArray(node.elements))
      throw Error("Unexpected Elementor structure.");
    if (node.elType === "widget" && typeof node.widgetType === "string")
      widgets.set(node.widgetType, (widgets.get(node.widgetType) ?? 0) + 1);
    for (const child of node.elements) nodes.push(child);
  }
  return Object.fromEntries(widgets);
}

export function bodyMeasure(html) {
  const { text, headings, lists, paragraphs, links } = htmlShape(html);
  return {
    utf16: html.length,
    utf8: Buffer.byteLength(html),
    headings,
    lists,
    paragraphs,
    links: links.length,
    nonempty_link_destinations: links.filter(Boolean).length,
    normalized_visible_text: text.replace(/\s+/gu, ""),
  };
}

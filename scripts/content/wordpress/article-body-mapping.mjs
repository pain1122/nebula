import { parseFragment, serialize } from "../../../frontend/node_modules/parse5/dist/index.js";
import { htmlShape, meaningful } from "./corpus-shapes.mjs";
import { convertBody } from "./pilot.mjs";

export const BODY_MAPPING_VERSION = "sapiba-article-body-samples-2026-11-19.1";
const MAX_SOURCE_BYTES = 8 * 1024 * 1024;

export function normalizeArticleBody(raw, origin, { wrapPlainText = false } = {}) {
  if (typeof raw !== "string" || Buffer.byteLength(raw) > MAX_SOURCE_BYTES)
    throw Error("Invalid source body size or type.");
  const tree = parseFragment(raw);
  const pending = [tree];
  const anchors = [];
  let nodes = 0;
  let rewritten = false;
  while (pending.length) {
    const node = pending.pop();
    if (++nodes > 100000) throw Error("Source DOM exceeds bound.");
    if (node.nodeName === "a") {
      const href = node.attrs.find((attribute) => attribute.name === "href");
      const value = href?.value.trim() ?? "";
      if (value.startsWith("#") || !value) {
        const reason = !value ? "empty_destination" : value === "#" ? "placeholder" : "fragment";
        anchors.push({ reason, source_href: href?.value ?? null });
        if (href && href.value !== "") {
          node.attrs = node.attrs.filter((attribute) => attribute !== href);
          rewritten = true;
        }
      }
    }
    const children = node.childNodes ?? [];
    for (let index = children.length - 1; index >= 0; index--) pending.push(children[index]);
  }

  const converted = convertBody(rewritten ? serialize(tree) : raw, origin);
  const plain = tree.childNodes.every((node) => node.nodeName === "#text");
  const segments = plain
    ? converted.html
        .split(/\n(?:[ \t]*\n)+/u)
        .map((part) => part.trim())
        .filter(meaningful)
    : [];
  const paragraphs =
    segments.length > 1 || (wrapPlainText && segments.length === 1)
      ? segments.map((segment) => `<p>${segment}</p>`)
      : [];
  const html = paragraphs.length ? paragraphs.join("\n") : converted.html;
  const holds = [];
  if (converted.images.length) holds.push("inline_media_not_admitted");
  if (converted.shortcodes.length) holds.push("unconverted_source_shortcodes");
  if (Object.keys(converted.unsupported).length) holds.push("unsupported_source_elements");
  if (anchors.some(({ reason }) => reason === "fragment"))
    holds.push("unresolved_document_fragments");
  if ((converted.removed.unsafe_link ?? 0) > anchors.length)
    holds.push("unresolved_anchor_destinations");
  const visible = (source) => htmlShape(source).text.replace(/\s+/gu, "");
  return {
    ...converted,
    html,
    text_retained: converted.text_retained && visible(raw) === visible(html),
    generated_paragraphs: paragraphs.length,
    anchors,
    publication_holds: holds,
  };
}

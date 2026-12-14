import { bodyMeasure, htmlShape, meaningful } from "./corpus-shapes.mjs";
import { normalizeArticleBody } from "./article-body-mapping.mjs";

const documentRoles = new Set(["section", "column", "container"]);
const headingInlineTags = new Set(["br", "strong", "em", "b", "i", "u", "a"]);
const simpleFields = new Map([
  ["text-editor", [["editor", "body"]]],
  ["heading", [["title", "h2"]]],
  [
    "bdt-animated-card",
    [
      ["title_text", "h3"],
      ["sub_title_text", "h4"],
      ["description_text", "body"],
    ],
  ],
  ["slider_revolution", [["shortcode", "body"]]],
  ["image", []],
]);
const repeatedFields = new Map([
  [
    "tabs",
    [
      "tabs",
      [
        ["tab_title", "h3"],
        ["tab_content", "body"],
      ],
    ],
  ],
  [
    "bdt-accordion",
    [
      "tabs",
      [
        ["tab_title", "h3"],
        ["tab_content", "body"],
      ],
    ],
  ],
  [
    "slides",
    [
      "slides",
      [
        ["heading", "h3"],
        ["description", "body"],
      ],
    ],
  ],
]);

function object(value) {
  return value && typeof value === "object" && !Array.isArray(value);
}

// The input is a selected _elementor_data value. Inspection follows the stored node and row arrays.
export function inspectElementorBody(value, origin) {
  if (typeof value !== "string" || Buffer.byteLength(value) > 2 * 1024 * 1024)
    throw Error("Invalid Elementor document size or type.");
  const tree = JSON.parse(value);
  if (!Array.isArray(tree)) throw Error("Invalid Elementor root.");

  const widgets = [];
  const fields = [];
  const controls = [];
  const media = [];
  const sources = [];
  const holds = new Set();
  const widgetIds = new Set();
  let nodeCount = 0;
  let settingsCount = 0;

  function inventoryMedia(value, path, depth = 0) {
    if (!value || typeof value !== "object") return;
    if (++settingsCount > 50000 || depth > 24) throw Error("Elementor settings exceed bound.");
    if (typeof value.url === "string" && meaningful(value.url) && Object.hasOwn(value, "id"))
      media.push({ path, id: value.id, url: value.url, alt: value.alt ?? "" });
    for (const [key, entry] of Object.entries(value))
      inventoryMedia(entry, `${path}.${key}`, depth + 1);
  }

  function preserveLabel(widget, key, value, path) {
    if (typeof value === "string" && meaningful(value)) controls.push({ widget, path, key, value });
  }

  function addFields(definitions, settings, path, widget, type) {
    for (const [key, role] of definitions) {
      const raw = settings[key];
      if (raw === undefined) continue;
      if (typeof raw !== "string") throw Error("Invalid Elementor text field.");
      const sourceText = bodyMeasure(raw).normalized_visible_text;
      const body = normalizeArticleBody(raw, origin, { wrapPlainText: role === "body" });
      for (const hold of body.publication_holds) holds.add(hold);
      if (!body.text_retained) holds.add("elementor_visible_text_review");
      for (const image of body.images) media.push({ path: `${path}.${key}`, ...image });
      if (!meaningful(sourceText)) continue;
      const inline = [...htmlShape(body.html).tags.keys()].every((tag) =>
        headingInlineTags.has(tag),
      );
      const isHeading = role !== "body" && inline;
      if (role !== "body" && !inline) holds.add("elementor_heading_markup_review");
      fields.push({
        path: `${path}.${key}`,
        widget,
        type,
        source_text: sourceText,
        html: isHeading ? `<${role}>${body.html}</${role}>` : body.html,
        links: body.links,
        anchors: body.anchors,
        shortcodes: body.shortcodes,
      });
    }
  }

  function visit(node, path, depth) {
    if (++nodeCount > 4096 || depth > 32 || !object(node) || !Array.isArray(node.elements))
      throw Error("Invalid or oversized Elementor tree.");
    if (!object(node.settings) && !(Array.isArray(node.settings) && !node.settings.length))
      throw Error("Invalid Elementor node settings.");
    const settings = node.settings;
    inventoryMedia(settings, `${path}.settings`);
    if (
      Object.keys(settings.__dynamic__ ?? {}).length ||
      [
        "hide_desktop",
        "hide_tablet",
        "hide_mobile",
        "display_condition",
        "display_condition_enable",
      ].some((key) => settings[key])
    )
      holds.add("elementor_visibility_review");

    if (node.elType === "widget") {
      const widget = node.id;
      const type = node.widgetType;
      if (
        typeof type !== "string" ||
        typeof widget !== "string" ||
        !widget ||
        widgetIds.has(widget)
      )
        throw Error("Invalid or duplicate Elementor widget.");
      widgetIds.add(widget);
      widgets.push({ path, widget, type });
      const fieldsPath = `${path}.settings`;
      preserveLabel(
        widget,
        "element_pack_widget_tooltip_text",
        settings.element_pack_widget_tooltip_text,
        fieldsPath,
      );
      if (simpleFields.has(type)) {
        addFields(simpleFields.get(type), settings, fieldsPath, widget, type);
        preserveLabel(widget, "readmore_text", settings.readmore_text, fieldsPath);
        preserveLabel(widget, "revslidertitle", settings.revslidertitle, fieldsPath);
      } else if (repeatedFields.has(type)) {
        const [collection, definitions] = repeatedFields.get(type);
        const rows = settings[collection];
        if (!Array.isArray(rows) || rows.length > 256 || rows.some((row) => !object(row)))
          throw Error("Invalid or oversized Elementor repeater.");
        rows.forEach((row, index) => {
          const rowPath = `${fieldsPath}.${collection}.${index}`;
          addFields(definitions, row, rowPath, widget, type);
          preserveLabel(widget, "button_text", row.button_text, rowPath);
        });
      } else if (type === "bdt-carousel") {
        const query = {};
        for (const [key, setting] of Object.entries(settings))
          if (key.startsWith("posts_")) query[key] = setting;
        sources.push({ path, widget, type, query });
        preserveLabel(widget, "read_more_text", settings.read_more_text, fieldsPath);
        holds.add("elementor_external_query_review");
      } else {
        holds.add("elementor_unmapped_widget_review");
      }
    } else if (!documentRoles.has(node.elType)) {
      holds.add("elementor_unmapped_container_review");
    }
    node.elements.forEach((child, index) => visit(child, `${path}.${index}`, depth + 1));
  }

  tree.forEach((node, index) => visit(node, String(index), 0));
  if (media.length) holds.add("elementor_media_not_admitted");
  if (controls.length) holds.add("elementor_controls_review");
  const html = fields.map((field) => field.html).join("\n");
  const sourceText = fields.map((field) => field.source_text).join("");
  return {
    widgets,
    fields,
    controls,
    media,
    sources,
    html,
    source_text: sourceText,
    text_retained: bodyMeasure(html).normalized_visible_text === sourceText,
    publication_holds: [...holds],
  };
}

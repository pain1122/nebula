import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeArticleBody } from "./article-body-mapping.mjs";
import { inspectElementorBody } from "./elementor-body.mjs";
import { htmlShape } from "./corpus-shapes.mjs";

const origin = "https://source.example/";
const widget = (id, widgetType, settings) => ({
  id,
  elType: "widget",
  widgetType,
  settings,
  elements: [],
});
const elementor = (...widgets) =>
  JSON.stringify([
    {
      elType: "section",
      settings: {},
      elements: [{ elType: "column", settings: {}, elements: widgets }],
    },
  ]);

test("plain text preserves decoded words, line order and blank-line boundaries", () => {
  const result = normalizeArticleBody(
    " first &amp; second\r\nnext line\r\n \r\nthird\n\n\nfourth ",
    origin,
  );
  assert.equal(result.html, "<p>first &amp; second\nnext line</p>\n<p>third</p>\n<p>fourth</p>");
  assert.equal(result.generated_paragraphs, 3);
  assert(result.text_retained);
});

test("paragraph normalization leaves structured content and shortcode holds intact", () => {
  const structured = normalizeArticleBody("<p>first</p>\n\n<ul><li>second</li></ul>", origin);
  assert.equal(structured.generated_paragraphs, 0);
  assert.equal(htmlShape(structured.html).lists, 1);
  const shortcode = normalizeArticleBody("one\n\n[rev_slider alias=sample][/rev_slider]", origin);
  assert.equal(shortcode.generated_paragraphs, 2);
  assert(shortcode.html.includes("[rev_slider alias=sample][/rev_slider]"));
  assert(shortcode.publication_holds.includes("unconverted_source_shortcodes"));
});

test("bare placeholders and missing destinations keep labels and real links in order", () => {
  const raw = `<a href=" # "><strong>one</strong></a><a>two</a><a href="  ">three</a><a href="/post">four</a><a href="https://elsewhere.example/">five</a>`;
  const result = normalizeArticleBody(raw, origin);
  assert.deepEqual(result.anchors, [
    { reason: "placeholder", source_href: " # " },
    { reason: "empty_destination", source_href: null },
    { reason: "empty_destination", source_href: "  " },
  ]);
  assert.equal(htmlShape(result.html).text, "onetwothreefourfive");
  assert.deepEqual(htmlShape(result.html).links, [
    "https://source.example/post",
    "https://elsewhere.example/",
  ]);
  assert(result.html.startsWith("<strong>one</strong>"));
});

test("fragment navigation and an unsupported destination leave evidence and holds", () => {
  const result = normalizeArticleBody(
    `<a href="#part">visible section</a><h2 id="part">heading</h2><a href="javascript:void(0)">control</a>`,
    origin,
  );
  assert.deepEqual(result.anchors, [{ reason: "fragment", source_href: "#part" }]);
  assert.deepEqual(result.publication_holds, [
    "unresolved_document_fragments",
    "unresolved_anchor_destinations",
  ]);
  assert.deepEqual(htmlShape(result.html).links, []);
  assert.equal(htmlShape(result.html).text, "visible sectionheadingcontrol");
});

test("Elementor text traverses widgets and repeaters in order, including identical fields", () => {
  const result = inspectElementorBody(
    elementor(
      widget("intro", "heading", { title: "start" }),
      widget("tabs", "tabs", {
        tabs: [
          { tab_title: "same", tab_content: "first panel" },
          { tab_title: "same", tab_content: "second panel" },
        ],
      }),
      widget("slides", "slides", {
        slides: [{ heading: "slide", description: "last body", button_text: "control" }],
      }),
    ),
    origin,
  );
  assert.equal(result.source_text, "startsamefirstpanelsamesecondpanelslidelastbody");
  assert(result.text_retained);
  assert.equal(htmlShape(result.html).headings, 4);
  assert.equal(htmlShape(result.html).paragraphs, 3);
  assert.deepEqual(
    result.controls.map(({ value }) => value),
    ["control"],
  );
});

test("Elementor evidence preserves media and legacy query without turning them into body links", () => {
  const result = inspectElementorBody(
    elementor(
      widget("card", "bdt-animated-card", {
        title_text: "card",
        image: { id: 9, url: `${origin}image.jpg` },
        description_text: "summary",
      }),
      widget("misc", "unmapped", { text: "unknown" }),
      widget("query", "bdt-carousel", {
        posts_include_by: ["terms"],
        posts_include_term_ids: ["938"],
        read_more_text: "read more",
      }),
    ),
    origin,
  );
  assert.equal(result.source_text, "cardsummary");
  assert.deepEqual(
    result.media.map(({ id }) => id),
    [9],
  );
  assert.deepEqual(
    result.sources.map(({ query }) => query.posts_include_term_ids),
    [["938"]],
  );
  assert.deepEqual(htmlShape(result.html).links, []);
  for (const hold of [
    "elementor_unmapped_widget_review",
    "elementor_external_query_review",
    "elementor_media_not_admitted",
  ])
    assert(result.publication_holds.includes(hold));
});

test("malformed builder structure and duplicate widget identities are refused", () => {
  assert.throws(() => inspectElementorBody("{}", origin), /root/);
  assert.throws(
    () => inspectElementorBody(elementor(widget("one", "tabs", { tabs: {} })), origin),
    /repeater/,
  );
  assert.throws(
    () => inspectElementorBody(elementor(widget("one", "heading", { title: [] })), origin),
    /text field/,
  );
  const duplicate = widget("dupe", "heading", { title: "sample" });
  assert.throws(() => inspectElementorBody(elementor(duplicate, duplicate), origin), /duplicate/);
});

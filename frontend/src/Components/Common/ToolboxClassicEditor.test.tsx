import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { EditorConfig } from "ckeditor5";

const editorConfig = vi.hoisted(() => vi.fn<(config: EditorConfig) => void>());

vi.mock("ckeditor5", () => {
  const plugin = (pluginName: string) =>
    class {
      static readonly pluginName = pluginName;
    };

  return {
    Autoformat: plugin("Autoformat"),
    BlockQuote: plugin("BlockQuote"),
    Bold: plugin("Bold"),
    ClassicEditor: class {},
    Essentials: plugin("Essentials"),
    Fullscreen: plugin("Fullscreen"),
    Heading: plugin("Heading"),
    Image: plugin("Image"),
    ImageCaption: plugin("ImageCaption"),
    ImageStyle: plugin("ImageStyle"),
    ImageToolbar: plugin("ImageToolbar"),
    ImageUpload: plugin("ImageUpload"),
    Indent: plugin("Indent"),
    Italic: plugin("Italic"),
    Link: plugin("Link"),
    List: plugin("List"),
    MediaEmbed: plugin("MediaEmbed"),
    Paragraph: plugin("Paragraph"),
    Plugin: plugin("Plugin"),
    ButtonView: class {},
    PasteFromOffice: plugin("PasteFromOffice"),
    Table: plugin("Table"),
    TableToolbar: plugin("TableToolbar"),
    Underline: plugin("Underline"),
  };
});

vi.mock("@ckeditor/ckeditor5-react", () => ({
  CKEditor: ({ config }: { config: EditorConfig }) => {
    editorConfig(config);
    return null;
  },
}));

import { ArticleClassicEditor, toolboxClassicEditorConfig } from "./ToolboxClassicEditor";

describe("toolbox CKEditor GPL contract", () => {
  it("uses the approved GPL key and the retained classic-editor controls", () => {
    expect(toolboxClassicEditorConfig.licenseKey).toBe("GPL");
    expect(toolboxClassicEditorConfig.toolbar).toEqual([
      "fullscreen",
      "|",
      "undo",
      "redo",
      "|",
      "heading",
      "|",
      "bold",
      "italic",
      "link",
      "|",
      "bulletedList",
      "numberedList",
      "|",
      "outdent",
      "indent",
      "|",
      "blockQuote",
      "insertTable",
      "mediaEmbed",
    ]);
    expect(toolboxClassicEditorConfig.plugins.map((plugin) => plugin.pluginName)).toEqual(
      expect.arrayContaining(["Essentials", "Fullscreen", "Heading", "Image", "List", "Table"]),
    );
  });
  it("enables fullscreen alongside the article File Manager", () => {
    render(<ArticleClassicEditor locale="en" contentLocale="fa" onBrowse={vi.fn()} />);
    const config = editorConfig.mock.lastCall![0];
    expect(config.language).toEqual({ ui: "en", content: "fa" });
    expect(config.toolbar).toEqual(expect.arrayContaining(["fullscreen", "articleFileManager"]));
    expect(
      config.plugins?.some(
        (plugin) => typeof plugin !== "string" && plugin.pluginName === "Fullscreen",
      ),
    ).toBe(true);
  });
});

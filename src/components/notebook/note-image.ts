import { Node, mergeAttributes } from "@tiptap/core";

const IMAGE_SOURCE = /^(?:data:image\/(?:png|jpeg|webp|gif);base64,[a-z\d+/]+=*|https:\/\/[^\s]+)$/i;

export function isSafeNoteImageSource(value: unknown): value is string {
  return typeof value === "string" && IMAGE_SOURCE.test(value);
}

export const NoteImage = Node.create({
  name: "image",
  group: "block",
  atom: true,
  selectable: true,
  draggable: true,

  addAttributes() {
    return {
      src: {
        default: null,
        parseHTML: (element) => element.getAttribute("src"),
        renderHTML: (attributes) =>
          isSafeNoteImageSource(attributes.src) ? { src: attributes.src } : {},
      },
      alt: { default: "Imagen pegada" },
    };
  },

  parseHTML() {
    return [{ tag: "img[src]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["img", mergeAttributes(HTMLAttributes, { class: "note-image" })];
  },
});

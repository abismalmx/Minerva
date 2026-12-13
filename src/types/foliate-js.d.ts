/**
 * Declaraciones de foliate-js@1.0.1 verificadas contra la fuente instalada
 * (node_modules/foliate-js/): view.js, overlayer.js, search.js, text-walker.js.
 * El paquete no publica tipos; estas firmas cubren la superficie que usa
 * Minerva y nada más.
 */

declare module "foliate-js/view.js" {
  export interface FoliateSection {
    load(): string | Promise<string>;
    unload?(): void;
    createDocument?(): Document | Promise<Document>;
    size: number;
    linear?: string;
    cfi?: string;
    id: string;
  }

  export interface FoliateTocItem {
    label: string;
    href: string;
    subitems?: FoliateTocItem[];
  }

  export interface FoliateContributor {
    name: string;
    sortAs?: string;
  }

  export interface FoliateMetadata {
    title?: string | Record<string, string>;
    author?: FoliateContributor | FoliateContributor[] | string;
    language?: string | string[];
    description?: string;
    publisher?: FoliateContributor | string;
    published?: string;
    identifier?: string;
  }

  export interface FoliateBook {
    sections: FoliateSection[];
    toc?: FoliateTocItem[];
    pageList?: FoliateTocItem[];
    landmarks?: { type: string[]; href: string }[];
    metadata?: FoliateMetadata;
    dir?: string;
    rendition?: { layout?: string };
    getCover?(): Promise<Blob | null>;
    splitTOCHref?(href: string): [string, string | null];
    resolveHref(href: string): Promise<{ index: number; anchor(doc: Document): Element | Range }>;
  }

  export interface RelocateDetail {
    cfi: string;
    fraction: number;
    tocItem?: FoliateTocItem | null;
    pageItem?: FoliateTocItem | null;
    range?: Range;
  }

  export interface FoliateAnnotation {
    value: string;
    color?: string;
    note?: string;
  }

  export interface FoliateContent {
    doc: Document;
    index: number;
    overlayer?: unknown;
  }

  export type DrawFunction = (
    rects: DOMRect[],
    options?: { color?: string; width?: number; padding?: number },
  ) => SVGElement;

  export interface FoliateRenderer extends HTMLElement {
    setStyles?(css: string): void;
    getContents(): FoliateContent[];
    readonly scrolled: boolean;
    containerPosition: number;
    scrollBy(dx: number, dy: number): void;
    /** Índice 0-based de la página visible de la sección (0 = sentinela). */
    readonly page: number;
    /** Páginas de la sección incluidas las dos sentinela en blanco. */
    readonly pages: number;
  }

  /** Requiere `File` (con `name`): el detector de formato lee `file.name`. */
  export function makeBook(file: File | string): Promise<FoliateBook>;

  export class View extends HTMLElement {
    book: FoliateBook;
    renderer: FoliateRenderer;
    lastLocation: RelocateDetail | null;
    open(book: FoliateBook | File | Blob | string): Promise<void>;
    init(opts: { lastLocation?: string | null; showTextStart?: boolean }): Promise<void>;
    close(): void;
    goTo(target: string | number): Promise<unknown>;
    goToFraction(fraction: number): Promise<void>;
    next(distance?: number): Promise<void>;
    prev(distance?: number): Promise<void>;
    goLeft(): Promise<void>;
    goRight(): Promise<void>;
    getCFI(index: number, range?: Range): string;
    addAnnotation(
      annotation: FoliateAnnotation,
    ): Promise<{ index: number; label: string } | undefined>;
    deleteAnnotation(annotation: FoliateAnnotation): Promise<unknown>;
    showAnnotation(annotation: FoliateAnnotation): Promise<void>;
    getSectionFractions(): number[];
    addEventListener(
      type: "relocate",
      listener: (event: CustomEvent<RelocateDetail>) => void,
      options?: boolean | AddEventListenerOptions,
    ): void;
    addEventListener(
      type: "load",
      listener: (event: CustomEvent<{ doc: Document; index: number }>) => void,
      options?: boolean | AddEventListenerOptions,
    ): void;
    addEventListener(
      type: "create-overlay",
      listener: (event: CustomEvent<{ index: number }>) => void,
      options?: boolean | AddEventListenerOptions,
    ): void;
    addEventListener(
      type: "draw-annotation",
      listener: (
        event: CustomEvent<{
          draw: (func: DrawFunction, options?: { color?: string; width?: number; padding?: number }) => void;
          annotation: FoliateAnnotation;
          doc: Document;
          range: Range;
        }>,
      ) => void,
      options?: boolean | AddEventListenerOptions,
    ): void;
    addEventListener(
      type: "show-annotation",
      listener: (event: CustomEvent<{ value: string; index: number; range: Range }>) => void,
      options?: boolean | AddEventListenerOptions,
    ): void;
    addEventListener(
      type: "external-link",
      listener: (event: CustomEvent<{ a: HTMLAnchorElement; href: string }>) => void,
      options?: boolean | AddEventListenerOptions,
    ): void;
    addEventListener(
      type: "link",
      listener: (event: CustomEvent<{ a: HTMLAnchorElement; href: string }>) => void,
      options?: boolean | AddEventListenerOptions,
    ): void;
    addEventListener(
      type: string,
      listener: EventListenerOrEventListenerObject,
      options?: boolean | AddEventListenerOptions,
    ): void;
  }
}

declare module "foliate-js/footnotes.js" {
  import type { FoliateBook, View } from "foliate-js/view.js";

  export interface FootnoteRenderDetail {
    view: View;
    href: string;
    type: string | null;
    hidden: boolean;
    target: Element | Range;
  }

  export class FootnoteHandler extends EventTarget {
    detectFootnotes: boolean;
    handle(
      book: FoliateBook,
      event: { detail: { a: HTMLAnchorElement; href: string }; preventDefault(): void },
    ): Promise<void> | undefined;
    addEventListener(
      type: "render",
      listener: (event: CustomEvent<FootnoteRenderDetail>) => void,
      options?: boolean | AddEventListenerOptions,
    ): void;
    addEventListener(
      type: "before-render",
      listener: (event: CustomEvent<{ view: View }>) => void,
      options?: boolean | AddEventListenerOptions,
    ): void;
    addEventListener(
      type: string,
      listener: EventListenerOrEventListenerObject,
      options?: boolean | AddEventListenerOptions,
    ): void;
  }
}

declare module "foliate-js/overlayer.js" {
  import type { DrawFunction } from "foliate-js/view.js";

  export class Overlayer {
    constructor(doc: Document);
    add(
      key: string,
      range: Range,
      draw: DrawFunction,
      options?: { color?: string; width?: number; padding?: number },
    ): void;
    remove(key: string): void;
    redraw(): void;
    hitTest(event: MouseEvent): [string, Range] | [];
    static underline: DrawFunction;
    static strikethrough: DrawFunction;
    static squiggly: DrawFunction;
    static highlight: DrawFunction;
    static outline: DrawFunction;
  }
}

declare module "foliate-js/text-walker.js" {
  export type TextWalkerFn = (
    x: Document | Range,
    func: (
      strs: string[],
      makeRange: (
        startIndex: number,
        startOffset: number,
        endIndex: number,
        endOffset: number,
      ) => Range,
    ) => Generator<unknown, void, unknown>,
  ) => Generator<unknown, void, unknown>;

  export const textWalker: TextWalkerFn;
}

declare module "foliate-js/search.js" {
  import type { TextWalkerFn } from "foliate-js/text-walker.js";

  export interface SearchExcerpt {
    pre: string;
    match: string;
    post: string;
  }

  export interface SearchMatch {
    range: Range;
    excerpt: SearchExcerpt;
  }

  export interface SearchOptions {
    locales?: string;
    sensitivity?: "base" | "accent" | "case" | "variant";
    granularity?: "grapheme" | "word" | "sentence";
    matchWholeWords?: boolean;
  }

  export function searchMatcher(
    walker: TextWalkerFn,
    options?: SearchOptions,
  ): (doc: Document, query: string) => Generator<SearchMatch, void, unknown>;

  export function search(
    strs: string[],
    query: string,
    options?: SearchOptions,
  ): Generator<SearchMatch, void, unknown>;
}
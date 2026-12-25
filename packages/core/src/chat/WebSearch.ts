import { ConfigurationError, UnsupportedFeatureError } from "../errors/index.js";
import type { Provider, Usage } from "../providers/Provider.js";
import { logger } from "../utils/logger.js";

/** Settings for the provider's own web search. See `Chat.withWebSearch`. */
export interface WebSearchOptions {
  /** Search only these sites, such as "nodejs.org". Providers that can't filter throw. */
  allowedDomains?: string[];
  /** Never use these sites. Providers that can't filter throw. */
  blockedDomains?: string[];
  /** The most searches one request may run, where the provider takes a limit */
  maxUses?: number;
  /** Where the user is, for local results, where the provider takes a location */
  userLocation?: {
    city?: string;
    region?: string;
    /** Two letters, such as "IN" */
    country?: string;
    /** IANA name, such as "Asia/Kolkata" */
    timezone?: string;
  };
  /** Fields merged into the provider's own search tool, in its vocabulary */
  providerOptions?: Record<string, unknown>;
}

/** Links part of an answer to the source that supports it. A provider may leave fields out. */
export interface Citation {
  url?: string;
  title?: string;
  /** The passage quoted from the source */
  citedText?: string;
  /** The part of the answer the source supports */
  text?: string;
  /** Where that part starts in the answer: `answer.slice(startIndex, endIndex) === text` */
  startIndex?: number;
  endIndex?: number;
}

/** A page a web search returned, cited or not. */
export interface WebSource {
  url: string;
  title?: string;
}

type SearchOption = "allowedDomains" | "blockedDomains" | "maxUses" | "userLocation";
const DOMAIN_OPTIONS: SearchOption[] = ["allowedDomains", "blockedDomains"];

/**
 * Checks a request's search options against what a provider takes. A domain filter it can't apply
 * throws, since unfiltered results would look filtered; the others are left out with a warning.
 */
export function checkSearchOptions(
  provider: string,
  options: WebSearchOptions,
  supported: SearchOption[]
): void {
  for (const option of ["allowedDomains", "blockedDomains", "maxUses", "userLocation"] as const) {
    if (options[option] === undefined || supported.includes(option)) continue;
    if (DOMAIN_OPTIONS.includes(option)) {
      throw new ConfigurationError(`${provider} web search does not take ${option}.`);
    }
    logger.warn(`${provider} web search does not take ${option}; searching without it.`);
  }
}

/** Throws unless the provider can search the web with this model. */
export function validateWebSearch(
  provider: Provider,
  model: string,
  options: { webSearch?: WebSearchOptions; assumeModelExists?: boolean }
): void {
  if (!options.webSearch) return;
  const supports = provider.capabilities?.supportsWebSearch;
  if (!supports) throw new UnsupportedFeatureError(provider.id, "web search");
  if (!options.assumeModelExists && !supports(model)) {
    throw new UnsupportedFeatureError(provider.id, `web search with ${model}`);
  }
}

/** `{ type: "approximate", ... }`, the shape most providers take a location in */
export function approximateLocation(options: WebSearchOptions) {
  return options.userLocation ? { type: "approximate", ...options.userLocation } : undefined;
}

/** The sources with each address once, in the order they came; undefined when there are none. */
export function uniqueSources(sources: WebSource[]): WebSource[] | undefined {
  const byUrl = new Map<string, WebSource>();
  for (const { url, title } of sources) {
    const known = byUrl.get(url);
    if (!known) byUrl.set(url, title ? { url, title } : { url });
    else if (!known.title && title) known.title = title;
  }
  return byUrl.size ? [...byUrl.values()] : undefined;
}

/**
 * Turns an offset counted in Unicode characters, as providers count, into a JavaScript string
 * index, which counts an emoji as two.
 */
export function stringIndex(text: string, characters: number): number {
  let index = 0;
  for (let seen = 0; seen < characters && index < text.length; seen++) {
    index += text.codePointAt(index)! > 0xffff ? 2 : 1;
  }
  return index;
}

/** An annotation as OpenAI's APIs and those like them send it */
export interface UrlCitation {
  type?: string;
  url?: string;
  title?: string;
  content?: string;
  start_index?: number;
  end_index?: number;
  /** Chat Completions nests the fields here; Responses has them at the top */
  url_citation?: Omit<UrlCitation, "url_citation" | "type">;
}

/**
 * Citations from `url_citation` annotations. `text` is the text they annotate, and `offset` is
 * where it starts in the whole answer.
 */
export function citationsFromAnnotations(
  annotations: UrlCitation[] | null | undefined,
  text: string,
  offset = 0
): Citation[] {
  return (annotations ?? []).flatMap((annotation): Citation[] => {
    if (annotation.type && annotation.type !== "url_citation") return [];
    const details = annotation.url_citation ?? annotation;
    if (!details.url) return [];
    const citation: Citation = { url: details.url };
    // xAI numbers its citations and sends the number as the title.
    if (details.title && !/^\d+$/.test(details.title)) citation.title = details.title;
    if (details.content) citation.citedText = details.content;
    const { start_index: from, end_index: to } = details;
    if (typeof from === "number" && typeof to === "number" && to > from) {
      const start = stringIndex(text, from);
      const end = stringIndex(text, to);
      if (end > start) {
        citation.text = text.slice(start, end);
        citation.startIndex = offset + start;
        citation.endIndex = offset + end;
      }
    }
    return [citation];
  });
}

/** The pages an answer cites, for providers that don't list what they found */
export function sourcesFromCitations(citations: Citation[]): WebSource[] | undefined {
  return uniqueSources(citations.flatMap(({ url, title }) => (url ? [{ url, title }] : [])));
}

/** `web_search_requests` for a usage, left out when no search ran */
export function searchUsage(
  searches: number | null | undefined
): Pick<Usage, "web_search_requests"> {
  return searches ? { web_search_requests: searches } : {};
}

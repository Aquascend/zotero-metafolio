/* Offline fallback for recognizable publisher title pages. Never use filenames or the parent record. */
var ArticleMetadata = (() => {
  "use strict";

  function linesOf(page) {
    return String(page || "").slice(0, 24000).normalize("NFKC").replace(/\u00ad/g, "")
      .split(/\r?\n/).map(s => s.replace(/\s+/g, " ").trim()).filter(Boolean);
  }

  function compact(s) {
    return s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  }

  const doiLine = /^(?:doi\s*:\s*(?:https?:\/\/(?:dx\.)?doi\.org\/)?|https?:\/\/(?:dx\.)?doi\.org\/)(10\.\d{4,9}\/[a-z0-9._;()/:+-]+)(?=$|\s)/i;
  const articleType = /^(?:(?:original|research|review|technical) (?:article|report|note|paper)|review|full length article)$/i;
  const excluded = /^(?:supplement(?:al|ary)(?:\s+(?:material|document|information|data))?|supporting information|references|bibliography|preprint|arxiv\b|medrxiv\b|biorxiv\b|accepted manuscript|journal pre-proof|dissertation\b|doctoral thesis\b)/i;

  function validTitle(s) {
    return s.length >= 8 && s.length <= 420 && /[\p{L}]{2}/u.test(s) &&
      !/https?:|doi\s*:|copyright|licen[cs]e|you may also like|recommended articles|to cite this article|abstract\b|corresponding author|submitted (?:to|in)|\bet al\.?\b/i.test(s);
  }

  function standaloneDOI(lines, prefix) {
    const identifiers = new Map();
    for (const line of lines) {
      if (/^(?:references|bibliography|works cited)\b/i.test(line)) break;
      const found = doiLine.exec(line);
      if (found && found[1].toLowerCase().startsWith(prefix)) {
        const doi = found[1].replace(/[.;,]$/, "");
        identifiers.set(doi.toLowerCase(), [doi, line]);
      }
    }
    return identifiers.size === 1 ? [...identifiers.values()][0] : null;
  }

  // Publisher affiliation superscripts delimit authors even when the PDF omits commas.
  // Keep a byline only when every name and the end of the byline are accounted for.
  const marker = /(?:\s*,?\s*\d+(?:\s*,\s*[\d*∗]+)*|\s+[a-z](?:\s*,\s*(?:[a-z]|\d+|[*∗⇑]+))*)(?:[*∗⇑]+)?(?=\s|,|$)/gu;
  function bylineNames(value) {
    const parts = value.replace(/[\uE000-\uF8FF]/g, "").replace(marker, "|")
      .split(/\||,\s*|\s+(?:and|&)\s+/u)
      .map(s => s.trim().replace(/^(?:and|&)\s+/i, "")).filter(Boolean);
    const person = /^(?:\p{Lu}[\p{L}\p{M}.'’‐‑–-]*\s+)(?:(?:\p{Lu}[\p{L}\p{M}.'’‐‑–-]*|de|la|der|den|del|da|di|von|van|dos)\s+){0,5}\p{Lu}[\p{L}\p{M}.'’‐‑–-]*$/u;
    if (parts.length && parts.every(s => person.test(s) && !/\b(?:University|Department|Institute|Laboratory|Physics|Committee|Hospital|Research)\b/i.test(s))) return parts;
    return null;
  }

  function englishHeading(lines, start) {
    if (start < 0) return null;
    const author = lines.findIndex((s, i) => {
      if (i <= start || i > start + 8) return false;
      // Broken accents can obscure a name, but repeated affiliation markers
      // still identify the boundary between the title and the byline.
      if (/^\p{Lu}[^,]{2,65}\s+[a-z],(?:[*a-z0-9⇑∗]+,\s*)*\s*\p{Lu}[^,]{2,65}\s+[a-z][,\s]/u.test(s)) return true;
      const first = s.match(/^(.{3,65}?)(?:\s*,?\s*\d+|\s+[a-z](?=[,\s*∗⇑]|$))(?=[,\s*∗⇑\uE000-\uF8FF]|$)/u);
      if (first && bylineNames(first[1])) return true;
      return /^(?:(?:\d+\s*)?(?:School|Department|Faculty|Institute|University|Laboratory)|Medical Physics Laboratory)\b/i.test(lines[i + 1] || "") &&
        bylineNames(s.replace(/[*⁎∗]+$/u, ""));
    });
    if (author < 0) return null;
    const title = lines.slice(start, author).join(" ");
    if (!validTitle(title)) return null;
    const end = lines.findIndex((s, i) => i > author && i <= author + 12 &&
      /^(?:[a-z]\s+\p{Lu}|\d+\s*\p{Lu}|abstract\b|correspondence\b)/u.test(s));
    const credit = end < 0 ? "" : lines.slice(author, end).join(" ");
    return { title, credit, names: credit ? bylineNames(credit) : null };
  }

  function headerFields(result, heading) {
    result.put("title", heading.title);
    if (heading.names) result.put("authors", heading.names, heading.credit);
  }

  function scienceDirect(lines, result) {
    const list = lines.findIndex(s => /^contents lists available at sciencedirect$/i.test(s));
    if (list < 0 || !/^journal homepage:/i.test(lines[list + 2] || "")) return false;
    const journal = lines[list + 1];
    const imprint = lines.map(s => s.match(/^(.+?) (\d{1,4}) \(((?:19|20)\d{2})\) (\w+(?:\s*[-–]\s*\w+)?)$/))
      .find(m => m && compact(m[1]) === compact(journal));
    if (!imprint) return false;
    const type = lines.findIndex((s, i) => i < 15 && articleType.test(s));
    let start = type >= 0 ? type + 1 : list < 8 ? list + 3 : lines.indexOf(imprint[0]) + 1;
    while (start < 12 && /^(?:available online|[0-9]{4}-[0-9X]{4}\/|CC BY|licenses?\/|https?:\/\/creativecommons|nc-nd\/)/i.test(lines[start])) start++;
    const heading = englishHeading(lines, start);
    if (!heading) return false;
    // After the masthead an unlabeled section heading can resemble the first
    // line of a title. Abstain when the two cannot be distinguished.
    if (type < 0 && list < 8 && heading.title !== lines[start] &&
        lines[start].length < 35 && /^\p{Lu}/u.test(lines[start + 1])) return false;
    headerFields(result, heading);
    result.put("publicationTitle", journal);
    result.put("volume", imprint[2], imprint[0]);
    result.put("date", imprint[3], imprint[0]);
    if (/^(?:[A-Z]?\d+(?:[-–]\d+)?|e\d+)$/.test(imprint[4])) result.put("pages", imprint[4], imprint[0]);
    const doi = standaloneDOI(lines, "10.1016/");
    if (doi) result.put("DOI", ...doi);
    return true;
  }

  function scienceDirectPrint(lines, result) {
    if (lines[0] !== "Previous Next") return false;
    const at = lines.findIndex((s, i) => i < 5 && s.startsWith("Volume "));
    const imprint = lines[at]?.match(/^Volume (\d+), Issue (\d+), (\d{1,2} [A-Za-z]+ (?:19|20)\d{2}), Pages (\d+[-–]\d+)$/);
    const end = lines.indexOf("Show more");
    if (!imprint || at < 2 || end < at + 4 || end > at + 12 || !/^[A-Z ]{5,40}$/.test(lines[at + 1])) return false;
    const doi = standaloneDOI(lines.slice(end, end + 5), "10.1016/");
    if (!doi || !lines.slice(end, end + 6).includes("Get rights and content")) return false;
    const by = lines.findIndex((s, i) => i > at + 2 && i < end && /\s(?:PhD|MD|DVM)\s*(?:,|$)/.test(s));
    if (by < 0) return false;
    const title = lines.slice(at + 2, by).join(" ");
    if (!validTitle(title)) return false;
    result.put("title", title);
    const credit = lines.slice(by, end).join(" ");
    const names = bylineNames(credit.replace(/,?\s+(?:PhD|MD|DVM)\b/g, ""));
    if (names) result.put("authors", names, credit);
    result.put("publicationTitle", lines.slice(1, at).join(" "));
    result.put("volume", imprint[1], imprint[0]);
    result.put("issue", imprint[2], imprint[0]);
    result.put("date", imprint[3], imprint[0]);
    result.put("pages", imprint[4], imprint[0]);
    result.put("DOI", ...doi);
    return true;
  }

  function zeitschrift(lines, result) {
    if (!/^(?:Originalarbeit|Übersichtsarbeit|Technische Mitteilung|Recommendations|Short Communication)$/i.test(lines[0])) return false;
    const history = lines.findIndex((s, i) => i < 20 && /^Received \d+\b/i.test(s));
    if (history < 3 || !lines.slice(history, history + 6).some(s => /^Abstract\b/i.test(s))) return false;
    const footer = lines.findIndex(s => /^Z\.? Med\.? Phys\.? \d+ \((?:19|20)\d{2}\) \d+[-–]\d+(?=\s|$)/i.test(s));
    if (footer <= history || lines.slice(0, footer).some(s => /^(references|bibliography)\b/i.test(s))) return false;
    const imprint = lines[footer].match(/^Z\.? Med\.? Phys\.? (\d+) \(((?:19|20)\d{2})\) (\d+[-–]\d+)\b\s*/i);
    const doi = standaloneDOI([lines[footer].slice(imprint[0].length), lines[footer + 1] || ""], "10.1016/j.zemedi.");
    if (!doi) return false;
    // Unpaginated indexes sometimes join the byline to its first affiliation.
    // Reinsert the boundary only at an explicit department name.
    const front = lines.slice(0, history).flatMap(s => {
      const split = s.search(/\s+(?:1\s+)?Department of\b/);
      return split < 0 ? [s] : [s.slice(0, split), s.slice(split).trim()];
    });
    let heading = englishHeading(front, 1);
    if (!heading) {
      // A single line of credit may carry just a corresponding-author sign.
      const aff = front.findIndex((s, i) => i >= 3 && /^(?:[a-z]\s+\p{Lu}|Department of\b)/u.test(s));
      if (aff < 3) return false;
      const credit = front[aff - 1], title = front.slice(1, aff - 1).join(" ");
      const names = bylineNames(credit.replace(/\s*[∗⇑*]+(?=\s*,|\s*$)/g, ""));
      if (!validTitle(title) || (!names && !/\s+a,[⇑∗*],\s+.+\s+b$/.test(credit))) return false;
      heading = { title, names, credit };
    }
    headerFields(result, heading);
    result.put("publicationTitle", "Zeitschrift für Medizinische Physik", imprint[0]);
    result.put("date", imprint[2], imprint[0]);
    result.put("volume", imprint[1], imprint[0]);
    result.put("pages", imprint[3], imprint[0]);
    result.put("DOI", ...doi);
    return true;
  }

  function springer(lines, result) {
    // On older Springer title pages the DOI may wrap below the issue imprint.
    const imprint = /^([\p{L}][\p{L}\p{M}. &()-]{1,90}) \(((?:19|20)\d{2})\) (\d{1,4}):(\d+[-–]\d+) DOI:?\s+(10\.1007\/s[\w.-]+)$/iu;
    const header = imprint.exec(lines[0]) || imprint.exec(lines.slice(0, 2).join(" "));
    if (!header) return false;
    const section = header[0] === lines[0] ? 1 : 2;
    if (!/^(?:laboratory investigation|original (?:article|paper|research)|research article|review article)$/i.test(lines[section])) return false;
    const history = lines.findIndex((s, i) => i > section + 2 && i < section + 18 && /^Received:\s*\d/i.test(s));
    if (history < 0) return false;
    const abstract = lines.findIndex((s, i) => i > history && i <= history + 7 && /^Abstract\b/i.test(s));
    const dates = lines.slice(history, abstract).join(" ");
    if (abstract < 0 || !/\bAccepted:\s*\d/i.test(dates) || !/\bSpringer\b/i.test(dates)) return false;
    const by = lines.findIndex((s, i) => i > section + 1 && i < history && /[•·]/u.test(s));
    if (by < 0 || /^[•·]/u.test(lines[by])) return false;
    const title = lines.slice(section + 1, by).join(" ");
    const credit = lines.slice(by, history).join(" ");
    const names = credit.split(/[•·]/u).map(s => s.trim());
    if (!validTitle(title) || names.some(name => bylineNames(name)?.[0] !== name)) return false;
    headerFields(result, { title, names, credit });
    const abbreviated = /(?:^|\s)J\.?(?:\s|$)|\b[A-Za-z]{1,8}\.(?:\s|$)/.test(header[1]);
    result.put(abbreviated ? "journalAbbreviation" : "publicationTitle", header[1], header[0]);
    result.put("date", header[2], header[0]);
    result.put("volume", header[3], header[0]);
    result.put("pages", header[4], header[0]);
    result.put("DOI", header[5], header[0]);
    return true;
  }

  function physicalReview(lines, result) {
    const imprint = lines[0].match(/^(PHYSICAL REVIEW(?: [A-Z]+){0,4}) (\d+), (\d{6}) \(((?:19|20)\d{2})\)$/);
    if (!imprint) return false;
    const doi = standaloneDOI(lines.slice(1, 55), "10.1103/");
    const heading = englishHeading(lines, 1);
    if (!doi || !heading) return false;
    headerFields(result, heading);
    result.put("DOI", ...doi);
    result.put("publicationTitle", imprint[1], imprint[0]);
    result.put("volume", imprint[2], imprint[0]);
    result.put("pages", imprint[3], imprint[0]);
    result.put("date", imprint[4], imprint[0]);
    return true;
  }

  const wileyJournals = {
    mp: { name: "Medical Physics", check: /^med(?:ical)?\.?\s*phys(?:ics)?\.?$/i },
    acm2: { name: "Journal of Applied Clinical Medical Physics", check: /^(?:j\.?\s*appl\.?\s*clin\.?\s*med\.?\s*phys\.?|journal of applied clinical medical physics)$/i },
    jacmp: { name: "Journal of Applied Clinical Medical Physics", check: /^(?:j\.?\s*appl\.?\s*clin\.?\s*med\.?\s*phys\.?|journal of applied clinical medical physics)$/i },
    pro6: { name: "Precision Radiation Oncology", check: /^(?:prec(?:is)?\.?\s*radiat\.?\s*oncol\.?|precision radiation oncology)$/i },
    xrs: { name: "X-Ray Spectrometry", check: /^x-?ray spectrom(?:etry)?\.?$/i }
  };

  function wiley(lines, result) {
    const wileyType = /^(?:(?:original|research|review|technical|clinical|special|brief) (?:article|report|note|paper|communication)|review|full length article|short communication|radiation oncology physics|medical physics letter|case report)$/i;
    const type = lines.findIndex((s, i) => i < 15 && wileyType.test(s));
    if (type < 0 || !lines.slice(0, Math.min(lines.length, type + 5)).some(s => /\breceived\s*:/i.test(s))) return false;
    const doi = standaloneDOI(lines.slice(0, Math.min(lines.length, type + 8)), "10.1002/");
    if (!doi) return false;
    const citeRe = /([A-Za-z][A-Za-z .&-]{1,80}?)\.?\s+((?:19|20)\d{2});\s*(\d+)(?:\((\d+)\)|:(\d+))?:([A-Za-z]?\d+(?:[-–][A-Za-z]?\d+)?)\.?/;
    const urlRe = /(?:https?:\/\/)?(?:[a-z0-9-]+\.)?wileyonlinelibrary\.com\/journal\/([a-z0-9]+)\b/i;
    let citation = null;
    let slug = "";
    let citeQuote = "";
    for (const line of lines) {
      const urlM = line.match(urlRe);
      if (urlM && !slug) slug = urlM[1].toLowerCase();
      if (urlM) {
        const beforeOrAfter = line.replace(urlRe, " ").replace(/^\d+\s+/, "").trim();
        const m = beforeOrAfter.match(citeRe);
        if (m) {
          citation = m;
          slug = urlM[1].toLowerCase();
          citeQuote = line;
          break;
        }
      }
    }
    if (!citation && slug) {
      for (const line of lines) {
        const m = line.match(new RegExp("^" + citeRe.source + "$"));
        if (m) {
          citation = m;
          citeQuote = line;
          break;
        }
      }
    }
    if (!citation || !slug) return false;
    const known = wileyJournals[slug];
    if (known && !known.check.test(citation[1].trim())) return false;
    const heading = englishHeading(lines, type + 1);
    if (!heading) return false;
    headerFields(result, heading);
    if (known) {
      result.put("publicationTitle", known.name, citeQuote);
    } else {
      const label = citation[1].trim();
      const abbreviated = /(?:^|\s)[A-Za-z]{1,8}\.(?:\s|$)/.test(label);
      result.put(abbreviated ? "journalAbbreviation" : "publicationTitle", label, citeQuote);
    }
    result.put("date", citation[2], citeQuote);
    result.put("volume", citation[3], citeQuote);
    if (citation[4] || citation[5]) result.put("issue", citation[4] || citation[5], citeQuote);
    result.put("pages", citation[6], citeQuote);
    result.put("DOI", ...doi);
    return true;
  }

  function mdpi(lines, result) {
    let doi = standaloneDOI(lines, "10.3390/");
    const citeIdx = lines.findIndex(s => /^Citation:\s*/i.test(s));
    const citeBlock = citeIdx >= 0
      ? lines.slice(citeIdx, citeIdx + 8).join(" ").replace(/10\.3390\/\s+/g, "10.3390/")
      : "";
    const citeLine = /10\.3390\//i.test(citeBlock) ? citeBlock : "";
    if (!doi && citeLine) {
      const m = citeLine.match(/(10\.3390\/[A-Za-z0-9._;()/:+-]+)/i);
      if (m) doi = [m[1].replace(/[.;,]$/, ""), citeLine];
    }
    const imprintLine = lines.find(s => /^([A-Z][A-Za-z &-]{2,70}?)\s+((?:19|20)\d{2}),\s*(\d{1,4}),\s*([A-Za-z]?\d+(?:[-–]\d+)?)(?:;|\s+https?:\/\/|\s+doi)/i.test(s));
    if (!doi && imprintLine) {
      const m = imprintLine.match(/(10\.3390\/[A-Za-z0-9._;()/:+-]+)/i);
      if (m) doi = [m[1].replace(/[.;,]$/, ""), imprintLine];
    }
    if (!doi) return false;
    if (!lines.some(s => /www\.mdpi\.com\/journal\/|\bMDPI\b/i.test(s)) && !citeLine) return false;
    const citeMatch = citeLine?.match(/\b([A-Z][A-Za-z &-]{2,70}?)\s+((?:19|20)\d{2}),\s*(\d{1,4}),\s*([A-Za-z]?\d+(?:[-–]\d+)?)\.\s*(?:https?:\/\/(?:dx\.)?doi\.org\/)?(10\.3390\/[a-z0-9._;()/:+-]+)/i);
    const imprintMatch = imprintLine?.match(/^([A-Z][A-Za-z &-]{2,70}?)\s+((?:19|20)\d{2}),\s*(\d{1,4}),\s*([A-Za-z]?\d+(?:[-–]\d+)?)/i);
    const meta = imprintMatch || citeMatch;
    if (!meta) return false;
    const mdpiType = /^(?:Article|Review|Communication|Technical Note|Brief Report|Perspective|Case Report|Editorial|Concept Paper)$/i;
    const typeIdx = lines.findIndex((s, i) => i < 30 && mdpiType.test(s));
    if (typeIdx < 0) return false;
    const heading = englishHeading(lines, typeIdx + 1);
    if (!heading) return false;
    headerFields(result, heading);
    const quote = imprintLine || citeLine;
    result.put("publicationTitle", meta[1].trim(), quote);
    result.put("date", meta[2], quote);
    result.put("volume", meta[3], quote);
    result.put("pages", meta[4], quote);
    result.put("DOI", ...doi);
    return true;
  }

  function frontiers(lines, result) {
    let doi = standaloneDOI(lines, "10.3389/");
    if (!doi) {
      for (const s of lines.slice(0, 30)) {
        const m = s.match(/\bdoi\s*:\s*(10\.3389\/[A-Za-z0-9._;()/:+-]+)/i);
        if (m) {
          doi = [m[1].replace(/[.;,]$/, ""), s];
          break;
        }
      }
    }
    if (!doi) return false;
    const journalLine = lines.find(s => /\bFrontiers in [A-Z][A-Za-z &]{2,60}\b/.test(s));
    if (!journalLine && !lines.some(s => /www\.frontiersin\.org/i.test(s))) return false;
    const journalMatch = journalLine?.match(/\b(Frontiers in [A-Z][A-Za-z &]{2,60}?)(?=\s*\||\s*\d|\s*$)/);
    if (!journalMatch) return false;
    const frType = /^(?:ORIGINAL RESEARCH|REVIEW|MINI REVIEW|METHODS|BRIEF RESEARCH REPORT|PERSPECTIVE|TECHNOLOGY AND CODE|HYPOTHESIS AND THEORY|SYSTEMATIC REVIEW)(?:\s+published\s*:|\s*$)/i;
    let start = lines.findIndex((s, i) => i < 20 && frType.test(s));
    let heading = null;
    if (start >= 0) {
      let pos = start + 1;
      while (pos < lines.length && /^(?:OPEN ACCESS|published\s*:|doi\s*:|https?:\/\/|EDITED BY|REVIEWED BY|Frontiers in |\*Correspondence|Specialty section)/i.test(lines[pos])) pos++;
      heading = englishHeading(lines, pos);
    }
    if (!heading) {
      const citeIdx = lines.findIndex((s, i) => i < 25 && /^Citation\s*:/i.test(s));
      if (citeIdx >= 0) heading = englishHeading(lines, citeIdx + 1);
    }
    if (!heading) return false;
    headerFields(result, heading);
    result.put("publicationTitle", journalMatch[1].trim(), journalLine);
    result.put("DOI", ...doi);
    const pubDate = lines.slice(0, 25).map(s => s.match(/\bpublished\s*:\s*(\d{1,2}\s+[A-Za-z]+\s+((?:19|20)\d{2}))/i)).find(Boolean);
    if (pubDate) result.put("date", pubDate[2], pubDate[0]);
    else {
      const doiYear = doi[0].match(/^10\.3389\/[a-z]+\.((?:19|20)\d{2})\.(\d+)/i);
      if (doiYear) result.put("date", doiYear[1], doi[1]);
    }
    const cite = lines.map(s => s.match(/Front\.?\s+[A-Za-z.]+\s+(\d{1,4}):(\d+)\./i)).find(Boolean);
    const volArt = !cite && lines.map(s => s.match(/\bVolume\s+(\d{1,4})\s*\|\s*Article\s+(\d+)\b/i)).find(Boolean);
    if (cite) {
      result.put("volume", cite[1], cite[0]);
      result.put("pages", cite[2], cite[0]);
    } else if (volArt) {
      result.put("volume", volArt[1], volArt[0]);
      result.put("pages", volArt[2], volArt[0]);
    }
    return true;
  }

  function optica(lines, result) {
    let vol = "", iss = "", year = "", rawJournal = "", pageNum = "", imprintLine = "";
    for (const s of lines.slice(0, 35)) {
      const m1 = s.match(/\bVol\.\s*(\d+),\s*No\.\s*(\d+)\s*[/|]\s*(?:\d{1,2}\s+)?[A-Za-z]+\s+((?:19|20)\d{2})\s*[/|]\s*([A-Za-z][A-Za-z &]{3,50}?)(?:\s+(\d{1,6}))?$/i);
      if (m1) {
        [, vol, iss, year, rawJournal, pageNum = ""] = m1;
        imprintLine = s;
        break;
      }
      const m2 = s.match(/(?:\d{1,2}\s+)?[A-Za-z]+\s+((?:19|20)\d{2})\s*[/|]\s*Vol\.\s*(\d+),\s*No\.\s*(\d+)\s*[/|]\s*([A-Za-z][A-Za-z &]{3,50}?)(?:\s+(\d{1,6}))?$/i);
      if (m2) {
        [, year, vol, iss, rawJournal, pageNum = ""] = m2;
        imprintLine = s;
        break;
      }
    }
    if (!imprintLine) return false;
    const doi = standaloneDOI(lines, "10.1364/");
    if (!doi && !lines.some(s => /Optical Society of America|Optica Publishing Group|\(C\)\s*(?:19|20)\d{2}\s+OSA\b/i.test(s))) return false;
    rawJournal = rawJournal.trim();
    const journal = rawJournal === rawJournal.toUpperCase()
      ? rawJournal.toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase())
      : rawJournal;
    const imprintIdx = lines.indexOf(imprintLine);
    let start = imprintIdx === 0 ? 1 : 0;
    while (start < 10 && /^(?:Vol\.|Research Article|Letter|Review|https?:\/\/|doi\s*:|\d+$)/i.test(lines[start])) start++;
    const heading = englishHeading(lines, start);
    if (!heading) return false;
    headerFields(result, heading);
    result.put("publicationTitle", journal, imprintLine);
    result.put("volume", vol, imprintLine);
    result.put("issue", iss, imprintLine);
    result.put("date", year, imprintLine);
    if (pageNum) result.put("pages", pageNum, imprintLine);
    if (doi) result.put("DOI", ...doi);
    return true;
  }

  function natureBmc(lines, result) {
    let journal = "", year = "", vol = "", pageNum = "", imprintLine = "", isNature = false;
    for (const s of lines) {
      const m1 = s.match(/^((?:Scientific Reports|Nature [A-Z][A-Za-z &]{2,50}|Communications [A-Z][A-Za-z &]{2,40}|npj [A-Z][A-Za-z &]{2,40}))\s*\|\s*\(((?:19|20)\d{2})\)\s*(\d{1,4}):\s*(\d+)\b/);
      if (m1) {
        [, journal, year, vol, pageNum] = m1;
        imprintLine = s;
        isNature = true;
        break;
      }
      const m2 = s.match(/^((?:Scientific Reports|Nature [A-Z][A-Za-z &]{2,50}|Communications [A-Z][A-Za-z &]{2,40}|npj [A-Z][A-Za-z &]{2,40}))\s*\|\s*(\d{1,4}):\s*(\d+)\s*\|\s*DOI\s*:\s*(10\.1038\/[A-Za-z0-9._;()/:+-]+)/i);
      if (m2) {
        [, journal, vol, pageNum] = m2;
        imprintLine = s;
        isNature = true;
        break;
      }
    }
    if (!imprintLine) {
      const bmc = lines.slice(0, 15).map(s =>
        s.match(/\bet\s+al\.\s+([A-Z][A-Za-z &]{3,60}?)\s+\(((?:19|20)\d{2})\)\s*(\d{1,4}):(\d+)\b/)
      ).find(Boolean);
      if (bmc) {
        [, journal, year, vol, pageNum] = bmc;
        imprintLine = bmc[0];
      }
    }
    if (!imprintLine) return false;
    let doi = standaloneDOI(lines, isNature ? "10.1038/" : "10.1186/");
    if (!doi && isNature) {
      const inlineDoi = imprintLine.match(/(10\.1038\/[A-Za-z0-9._;()/:+-]+)/i);
      if (inlineDoi) doi = [inlineDoi[1].replace(/[.;,]$/, ""), imprintLine];
    }
    if (!doi) return false;
    if (!year) {
      const pubLine = lines.map(s => s.match(/\bPublished(?:\s+online)?\s*:\s*(?:\d{1,2}\s+[A-Za-z]+\s+)?((?:19|20)\d{2})\b/i)).find(Boolean);
      if (pubLine) year = pubLine[1];
      else {
        const doiYr = doi[0].match(/^10\.1038\/s\d+-0?(\d{2})-/i);
        if (doiYr) year = "20" + doiYr[1];
      }
    }
    const typeIdx = lines.findIndex((s, i) => i < 18 && /^(?:ARTICLE|RESEARCH|REVIEW|OPEN|ORIGINAL ARTICLE|RESEARCH ARTICLE|BRIEF COMMUNICATION|TECHNICAL ADVANCE|METHODOLOGY)$/i.test(s));
    const imprintIdx = lines.indexOf(imprintLine);
    let start = typeIdx >= 0 ? typeIdx + 1 : (imprintIdx >= 0 && imprintIdx < 12 ? imprintIdx + 1 : 0);
    while (start < 18 && /^(?:OPEN|OPEN ACCESS|ARTICLE|RESEARCH|REVIEW|https?:\/\/|doi\s*:|Check for updates|www\.nature\.com|Received\s*:)/i.test(lines[start])) start++;
    const heading = englishHeading(lines, start);
    if (!heading) return false;
    headerFields(result, heading);
    result.put("publicationTitle", journal.trim(), imprintLine);
    if (year) result.put("date", year, imprintLine);
    result.put("volume", vol, imprintLine);
    result.put("pages", pageNum, imprintLine);
    result.put("DOI", ...doi);
    return true;
  }

  function oxford(lines, result) {
    const oupMarker = lines.slice(0, 15).some(s => /Oxford University Press/i.test(s));
    let imprint = null, imprintLine = "", imprintIdx = -1;
    for (let i = 0; i < Math.min(15, lines.length); i++) {
      const m = lines[i].match(/^([A-Z][A-Za-z &:-]{3,80}?),\s*(?:Vol\.\s*)?(\d{1,4}),\s*(?:No\.\s*(\d{1,3}),\s*)?((?:19|20)\d{2}),\s*(?:pp\.\s*)?([A-Za-z]?\d+(?:[-–][A-Za-z]?\d+)?)\b/i);
      if (m) {
        imprint = m;
        imprintLine = lines[i];
        imprintIdx = i;
        break;
      }
    }
    if (!imprint) return false;
    let doi = standaloneDOI(lines.slice(0, 25), "10.1093/");
    if (!doi) {
      const inlineDoi = imprintLine.match(/(10\.1093\/[A-Za-z0-9._;()/:+-]+)/i);
      if (inlineDoi) doi = [inlineDoi[1].replace(/[.;,]$/, ""), imprintLine];
    }
    if (!doi && !oupMarker) return false;
    let start = imprintIdx + 1;
    while (start < imprintIdx + 6 && /^(?:Advance Access|Regular Paper|Review|Short Communication|Original Article|https?:\/\/|doi\s*:)/i.test(lines[start])) start++;
    const heading = englishHeading(lines, start);
    if (!heading) return false;
    headerFields(result, heading);
    result.put("publicationTitle", imprint[1].trim(), imprintLine);
    result.put("volume", imprint[2], imprintLine);
    if (imprint[3]) result.put("issue", imprint[3], imprintLine);
    result.put("date", imprint[4], imprintLine);
    result.put("pages", imprint[5], imprintLine);
    if (doi) result.put("DOI", ...doi);
    return true;
  }

  function ieee(lines, result) {
    const headerImprint = lines.slice(0, 12).map(s =>
      s.match(/^((?:IEEE (?:TRANSACTIONS|JOURNAL|LETTERS|ACCESS)[^,]{0,90}|PROCEEDINGS OF THE IEEE)),\s*VOL\.\s*(\d{1,4}),\s*(?:NO\.\s*(\d{1,3}),\s*)?(?:[A-Z]+\s+)?((?:19|20)\d{2})\b/i)
    ).find(Boolean);
    const footerImprint = !headerImprint && lines.map(s =>
      s.match(/^(?:\d+\s+)?((?:Proceedings of the IEEE|IEEE (?:Transactions|Journal|Letters|Access)[^|,]{0,90}))\s*[|,]\s*Vol\.\s*(\d{1,4}),\s*(?:No\.\s*(\d{1,3}),\s*)?(?:[A-Za-z]+\s+)?((?:19|20)\d{2})\b/i)
    ).find(Boolean);
    const imprint = headerImprint || footerImprint;
    if (!imprint) return false;
    const doiLineObj = lines.map(s => s.match(/(?:Digital Object Identifier\s*:?\s*|DOI\s*:\s*|https?:\/\/(?:dx\.)?doi\.org\/)(10\.1109\/[A-Za-z0-9._;()/:+-]+)/i)).find(Boolean);
    if (!doiLineObj) return false;
    const imprintIdx = lines.indexOf(imprint[0]);
    let start = headerImprint ? imprintIdx + 1 : 0;
    while (start < 8 && /^(?:INVITED PAPER|REGULAR PAPER|BRIEF PAPER|LETTERS?|SPECIAL ISSUE|REVIEW PAPER)$/i.test(lines[start])) start++;
    const cleanIEEEByline = s => s.replace(/^By\s+/i, "")
      .replace(/,\s*(?:Life\s+)?(?:Student\s+|Graduate\s+Student\s+|Senior\s+|Associate\s+)?(?:Member|Fellow),\s*IEEE/gi, "");
    const author = lines.findIndex((s, i) => {
      if (i <= start || i > start + 10) return false;
      if (/,\s*(?:Member|Senior Member|Fellow|Student Member),\s*IEEE/i.test(s) || /^By\s+\p{Lu}/u.test(s)) {
        return !!bylineNames(cleanIEEEByline(s));
      }
      return false;
    });
    let heading = null;
    if (author > start) {
      const title = lines.slice(start, author).join(" ");
      if (validTitle(title)) {
        const end = lines.findIndex((s, i) => i > author && i <= author + 8 && /^(?:Abstract|Index Terms|Manuscript received)\b/i.test(s));
        const credit = end > author ? lines.slice(author, end).join(" ") : lines[author];
        const names = bylineNames(cleanIEEEByline(credit));
        heading = { title, credit, names };
      }
    }
    if (!heading) heading = englishHeading(lines, start);
    if (!heading) return false;
    headerFields(result, heading);
    const rawJournal = imprint[1].trim();
    const journal = rawJournal === rawJournal.toUpperCase()
      ? rawJournal.toLowerCase().replace(/\b([a-z])/g, c => c.toUpperCase())
        .replace(/\bIeee\b/g, "IEEE").replace(/\b(On|In|Of|And|The|For|To)\b/g, m => m.toLowerCase())
        .replace(/^./, c => c.toUpperCase())
      : rawJournal;
    result.put("publicationTitle", journal, imprint[0]);
    result.put("volume", imprint[2], imprint[0]);
    if (imprint[3]) result.put("issue", imprint[3], imprint[0]);
    result.put("date", imprint[4], imprint[0]);
    result.put("DOI", doiLineObj[1].replace(/[.;,]$/, ""), doiLineObj[0]);
    return true;
  }

  function iop(pages, lines, result) {
    const idx = lines.findIndex((s, i) => i < 14 && /^to cite this article:/i.test(s));
    if (idx < 2) return false;
    const citation = lines[idx].match(/^To cite this article:\s*(.+?) ((?:19|20)\d{2}) ([\p{L}. &-]+) (\d+) (\w+)(?:$| View the article online)/iu);
    if (!citation || !lines.slice(idx, idx + 6).some(s => /view the article online for updates/i.test(s))) return false;
    // The new wrapper sometimes wraps its journal name after an ampersand.
    const journalEnd = /&$/.test(lines[0]) ? 2 : 1;
    const journal = lines.slice(0, journalEnd).join(" ");
    const pubType = /^(?:(?:topical )?review|paper|note|letter|technical note)(?:\s*[•·]\s*open access)?$/i;
    let start = journalEnd;
    if (pubType.test(lines[start])) start++;
    if (/^you may also like$/i.test(lines[start])) start++;
    const title = lines.slice(start, idx).join(" ");
    if (idx <= start || !validTitle(title) || journal.length > 95) return false;
    // Require the publisher wrapper or its corroborating article header, not a stray citation.
    if (!lines.some(s => /this content was downloaded from IP address/i.test(s)) &&
        !lines.some(s => /^IOP Publishing$/i.test(s))) return false;
    result.put("title", title);
    result.put("publicationTitle", journal);
    result.put("volume", citation[4], citation[0]);
    result.put("date", citation[2], citation[0]);
    const short = compact(citation[3]), firstPage = citation[5];
    if (/^\d{6}$|^\d{2}[A-Z]{2}\d{2}$/.test(firstPage)) result.put("pages", firstPage, citation[0]);
    const actual = pages[1] ? linesOf(pages[1]).slice(0, 60) : lines.slice(idx + 1);
    const i = actual.findIndex((s, line) => {
      if (line === 0 && s === firstPage && compact(actual[1] || "") === compact(journal)) return true;
      const imprint = s.replace(/^(?:IOP Publishing|Institute of Physics Publishing|Institute of Physics and Engineering in Medicine)\s+/i, "");
      const m = imprint.match(/^(.+?) (\d+) \(((?:19|20)\d{2})\) ([A-Z0-9]+)(?=\s|[-–.]|$)/i);
      return m && compact(m[1]) === short && m[2] === citation[4] && m[3] === citation[2] && m[4] === firstPage;
    });
    if (i < 0) return true;
    const page = pages[1] ? 1 : 0;
    const head = actual[i], range = head.match(/\) ([A-Z]?\d+[-–][A-Z]?\d+)\b/i);
    if (range) result.put("pages", range[1], head, page);
    // The issue header must identify the same work before borrowing its DOI.
    const identifier = head.match(/(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:)\s*10\.1088\/\S+/i);
    const doi = standaloneDOI([identifier?.[0] || "", actual[i + 1] || ""], "10.1088/");
    if (doi) result.put("DOI", ...doi, page);
    // Require the repeated article title, a full byline terminated by affiliations,
    // and agreement with the first author in the wrapper's recommended citation.
    const titleKey = compact(title);
    for (let pos = i + 1; pos < Math.min(i + 28, actual.length); pos++) {
      if (!titleKey.startsWith(compact(actual[pos]))) continue;
      let last = pos;
      while (last < pos + 7 && last + 1 < actual.length &&
          compact(actual.slice(pos, last + 1).join(" ")) !== titleKey) last++;
      if (compact(actual.slice(pos, last + 1).join(" ")) !== titleKey) continue;
      let startBy = last + 1;
      while (/^(?:received|revised|accepted for publication|published)$/i.test(actual[startBy]) &&
          /^\d{1,2} [A-Za-z]+ \d{4}$/.test(actual[startBy + 1] || "")) startBy += 2;
        const affiliation = /^(?:[\d†‡§‖]+\s+\p{Lu}|(?:Department|Institute|School|Faculty|Centre|Center) of\b|(?:Centre|Center) for\b)/u;
        const endBy = actual.findIndex((s, i) => i > startBy && i <= startBy + 10 && affiliation.test(s));
      if (endBy < 0) break;
      const credit = actual.slice(startBy, endBy).join(" ");
        const names = bylineNames(credit.replace(/[†‡§‖]/g, ""));
        const shortened = /\s+et\s*al\.?$/i.test(citation[1]);
        const cited = compact(citation[1].replace(/\s+et\s*al\.?$/i, ""));
        if (names && (shortened ? names.length > 1 && cited === compact(names[0])
          : cited === compact(names.join(" and ")))) {
        result.put("authors", names, credit, page);
      }
      break;
    }
    return true;
  }

  function chinese(lines, result) {
    const compactCN = s => s.replace(/\s|[\uE000-\uF8FF]/g, "");
    const cn = lines.slice(0, 22).map(compactCN);
    const volume = cn[0]?.match(/^第(\d+)卷第(\d+)期$/);
    const date = cn[1]?.match(/^((?:19|20)\d{2})年(0?[1-9]|1[0-2])月$/);
    if (!volume || !date || !/^\p{Script=Han}{3,30}$/u.test(cn[2] || "") || !cn.some(s => /^摘要:/.test(s))) return false;
    const affiliation = cn.findIndex((s,i) => i > 4 && i < 15 && /^\(.{2,80}(?:大学|学院|研究所|研究院|医院)/u.test(s));
    if (affiliation < 2) return false;
    const author = affiliation - 1, titleLine = author - 1;
    const names = cn[author].split(/[,、;]/);
    if (!names.every(s => /^\p{Script=Han}{2,4}$/u.test(s))) return false;
    if (!/^(?:[A-Za-z0-9.]+)?\p{Script=Han}/u.test(cn[titleLine]) || !validTitle(cn[titleLine])) return false;
    // Only join a fully letter-spaced OCR line. Ordinary English words keep their spaces.
    const title = /[\uE000-\uF8FF]/.test(lines[titleLine]) ? cn[titleLine] : lines[titleLine].replace(/(?<=\p{Script=Han}) +(?=\p{Script=Han})/gu, "");
    result.put("title", title, lines[titleLine]);
    result.put("publicationTitle", cn[2], lines[2]);
    result.put("volume", volume[1], lines[0]);
    result.put("issue", volume[2], lines[0]);
    result.put("date", date[1] + "-" + date[2].padStart(2,"0"), lines[1]);
    if (/[\uE000-\uF8FF]/.test(lines[author])) {
      result.warnings.push("作者行含有异常字形，文字层可能把姓名中的汉字读错，请对照原页填写。");
    } else {
      result.put("authors", names, lines[author]);
      result.fields.authorMode = "single";
    }
    const doiLines = lines.map(s => /^DOI\s*:/i.test(s) ? compactCN(s) : s);
    const doi = standaloneDOI(doiLines, "10.");
    if (doi) result.put("DOI", doi[0], lines[doiLines.indexOf(doi[1])]);
    return true;
  }

  function legacyMedicalPhysics(lines, result) {
    // The footer gives the issue date even when the copyright year differs.
    const imprint = lines.map(s => s.match(/^(\d+(?:-1)?) Med\. Phys\. (\d+)\s*[("„](\d+)(?:\)|…|\.{3})\s*,?\s*([A-Z][a-z]+) ((?:19|20)\d{2})\b/)).find(Boolean);
    if (!imprint) return false;
    const watermark = /^24734209, (\d{4}), (\d+(?:Part\d+)?), Downloaded from https:\/\/aapm\.onlinelibrary\.wiley\.com\/doi\/(10\.(?:1118|1002)\/[\w.-]+) by /i;
    const start = watermark.test(lines[0]) ? 1 : 0;
    const affiliation = /\b(?:Department of|School of|Institute of|University of|Medical Radiation Physics|Center of|Advanced Materials Group)\b/i;
    let author = -1;
    for (let i = start + 1; i < Math.min(start + 6, lines.length); i++) {
      // Distinguish a wrapped title line from the beginning of a byline.
      const s = lines[i].split(affiliation)[0].trim();
      const name = s.split(/,|\s+and\s+/)[0].replace(/[a-z][)!]$|[\u0352\u034d]/gu, "").trim();
      if (name && /^\p{Lu}[\p{L}\p{M}.’'-]+(?:\s+(?:\p{Lu}[\p{L}\p{M}.’'-]*|de|van|von)){1,4}$/u.test(name)
          && (affiliation.test(lines[i]) || affiliation.test(lines[i+1] || "") || /^Citation: Medical Physics\b/i.test(lines[i+1] || ""))) {
        author = i;
        break;
      }
    }
    if (author < 0) return false;
    const title = lines.slice(start, author).join(" ");
    if (!validTitle(title) || affiliation.test(title) ||
        /[\uFFFD]|[a-z]â(?=\s|$)|Downloaded|^\W|\b(?:point\/counterpoint|guest editorial|erratum to|Cancer Center)\b/i.test(title) ||
        lines.slice(start + 1, author).some(s => /^(?:\p{Lu}\.\s*)+\p{Lu}\p{Ll}+(?:\s|$)/u.test(s))) return false;
    result.put("title", title);
    result.put("publicationTitle", "Medical Physics", imprint[0]);
    result.put("volume", imprint[2], imprint[0]);
    result.put("issue", imprint[3], imprint[0]);
    result.put("date", imprint[5], imprint[0]);
    if (/\b[a-z][-‐‑–](?:index|factor|value)\b/i.test(title)) {
      result.warnings.push("题名含单字母指标，旧 PDF 的文字层可能把希腊字母读成拉丁字母，请核对原页。");
    }
    // A suffix -1 marks the article number used in electronic pagination.
    if (imprint[1].endsWith("-1")) result.put("pages", imprint[1].slice(0,-2), imprint[0]);
    const firstFooter = lines.findIndex(s => s.startsWith(imprint[0]));
    const marks = lines.slice(0, firstFooter + 3).map(s => s.match(watermark))
      .filter(m => m && m[1] === imprint[5] && m[2].split(/Part/i)[0] === imprint[3]);
    if (marks.length && marks.every(m => m[3] === marks[0][3])) {
      // Keep institutional download information out of the evidence excerpt.
      result.put("DOI", marks[0][3], marks[0][0].split(" by ")[0]);
      result.put("issue", marks[0][2], marks[0][0].split(", Downloaded")[0]);
    } else {
      const declared = new Set();
      for (const line of lines.slice(0, firstFooter + 1)) {
        if (/^(?:references|bibliography|articles you may be interested in)/i.test(line)) break;
        const label = line.match(/(?:\[DOI:\s*|\[https?:\/\/(?:dx\.)?doi\.org\/)(10\.(?:1118|1002)\/[\w.-]+)\]/i)
          || line.match(/^Citation:\s*Medical Physics\b.{0,80}?\bdoi:\s*(10\.(?:1118|1002)\/[\w.-]+)/i);
        if (label) declared.add(label[1]);
      }
      if (declared.size === 1) {
        const [doi] = declared;
        result.put("DOI", doi, "DOI: " + doi);
      }
    }
    return true;
  }

  function parsePages(pages, options = {}, firstPageNumber = 1) {
    function run(targetPages) {
      const lines = linesOf(targetPages?.[0]);
      if (!lines.length || lines.slice(0, 8).some(s => excluded.test(s))) return null;
      const fields = {}, evidence = {}, warnings = [];
      const result = { fields, warnings, put(key, value, quote = value, page = 0) {
        fields[key] = value;
        evidence[key] = (options.source === "cache" ? "索引片段 " : "第 ") + (page + firstPageNumber) +
          (options.source === "cache" ? "" : " 页") + " · " + quote;
      }};
      if (!chinese(lines, result) && !iop(targetPages, lines, result) && !scienceDirect(lines, result) &&
          !scienceDirectPrint(lines, result) && !wiley(lines, result) && !mdpi(lines, result) &&
          !frontiers(lines, result) && !optica(lines, result) && !natureBmc(lines, result) &&
          !oxford(lines, result) && !ieee(lines, result) && !physicalReview(lines, result) &&
          !springer(lines, result) && !zeitschrift(lines, result) && !legacyMedicalPhysics(lines, result)) return null;
      return { fields, evidence, warnings };
    }
    const primary = run(pages);
    if (primary) return primary;
    if (Array.isArray(options.columnPages) && options.columnPages[0] && options.columnPages[0] !== pages?.[0]) {
      return run(options.columnPages);
    }
    return null;
  }
  return { parsePages };
})();
if (typeof module !== "undefined" && module.exports) module.exports = ArticleMetadata;

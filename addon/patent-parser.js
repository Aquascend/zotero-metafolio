/* Chinese and English patent front pages use numbered bibliographic fields (INID codes).
 * Work only from the first page, including when the full-text index is used. */
var PatentMetadata = (() => {
  "use strict";

  const ENGLISH_MONTHS = {
    jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
    may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8,
    sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
  };
  const MONTH_PATTERN = "Jan(?:uary|\\.)?|Feb(?:ruary|\\.)?|Mar(?:ch|\\.)?|Apr(?:il|\\.)?|May\\.?|Jun(?:e|\\.)?|Jul(?:y|\\.)?|Aug(?:ust|\\.)?|Sep(?:t(?:ember|\\.)?|\\.)?|Oct(?:ober|\\.)?|Nov(?:ember|\\.)?|Dec(?:ember|\\.)?";
  const MONTH_FIRST_DATE = new RegExp("\\b(" + MONTH_PATTERN + ")\\s+(\\d{1,2})(?:st|nd|rd|th)?\\s*,?\\s*((?:19|20)\\d{2})\\b", "i");
  const DAY_FIRST_DATE = new RegExp("\\b(\\d{1,2})\\s+(" + MONTH_PATTERN + ")\\s*,?\\s*((?:19|20)\\d{2})\\b", "i");
  const US_STATE_CODES = new Set((
    "AL|AK|AZ|AR|CA|CO|CT|DE|DC|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|" +
    "MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|PR"
  ).split("|"));
  const CORPORATE_SUFFIX = /^(?:Inc\.?|LLC|L\.L\.C\.?|Ltd\.?|Limited|Corp\.?|Corporation|Co\.?|Company|PLC|LP|L\.P\.?|LLP|GmbH|AG|S\.A\.?|B\.V\.?|N\.V\.?|AB|SE|Oy|K\.K\.?)$/i;
  const HEADER_ONLY_INID = new Set(["10", "11", "12", "19", "43", "45"]);

  function normalize(line) {
    return line.normalize("NFKC").replace(/[\u00ad\u200b\ufeff]/g, "")
      .replace(/\s+/g, " ").trim();
  }

  function validCalendarDate(year, month, day) {
    const y = Number(year), m = Number(month), d = Number(day);
    if (m < 1 || m > 12 || d < 1 || d > new Date(Date.UTC(y, m, 0)).getUTCDate()) return "";
    return [String(y), String(m).padStart(2, "0"), String(d).padStart(2, "0")].join("-");
  }

  function dateISO(text) {
    const match = text.match(/^((?:19|20)\d{2})\s*[.年/-]\s*(\d{1,2})\s*[.月/-]\s*(\d{1,2})\s*日?$/);
    if (!match) return "";
    return validCalendarDate(match[1], match[2], match[3]);
  }

  function englishDateInfo(text) {
    const cleaned = String(text || "").replace(/^\*\s*/, "").trim();
    const monthFirst = cleaned.match(MONTH_FIRST_DATE);
    if (monthFirst) {
      const m = ENGLISH_MONTHS[monthFirst[1].replace(/\.$/, "").toLowerCase()];
      const iso = validCalendarDate(monthFirst[3], m, monthFirst[2]);
      if (iso) return { iso, raw: monthFirst[0] };
    }
    const dayFirst = cleaned.match(DAY_FIRST_DATE);
    if (dayFirst) {
      const m = ENGLISH_MONTHS[dayFirst[2].replace(/\.$/, "").toLowerCase()];
      const iso = validCalendarDate(dayFirst[3], m, dayFirst[1]);
      if (iso) return { iso, raw: dayFirst[0] };
    }
    const isoMatch = cleaned.match(/\b((?:19|20)\d{2})-(\d{1,2})-(\d{1,2})\b/);
    if (isoMatch) {
      const iso = validCalendarDate(isoMatch[1], isoMatch[2], isoMatch[3]);
      if (iso) return { iso, raw: isoMatch[0] };
    }
    const dotMatch = cleaned.match(/\b(\d{1,2})\.(\d{1,2})\.((?:19|20)\d{2})\b/);
    if (dotMatch) {
      const iso = validCalendarDate(dotMatch[3], dotMatch[2], dotMatch[1]);
      if (iso) return { iso, raw: dotMatch[0] };
    }
    return null;
  }

  function publicationNumber(text, granted) {
    const number = text.replace(/\s/g, "").toUpperCase();
    const pattern = granted ? /^CN\d{7,9}[BCUYS]\d?$/ : /^CN\d{7,9}A\d?$/;
    return pattern.test(number) ? number : "";
  }

  function englishPublicationNumber(text, country, granted, { requirePrefix = false } = {}) {
    const raw = String(text || "").trim();
    if (!raw) return null;
    if (country === "US") {
      if (granted) {
        const pattern = requirePrefix
          ? /\b(US)\s*((?:RE|PP|D|H|T)\s*)?([1-9]\d{0,2}(?:[,\s]\d{3}){1,2}|[1-9]\d{4,7})(?:\s*([BC]\d?|[ES]|P\d?))?(?=\s|$|[.,;)])/i
          : /(?:^|\b)(US)?\s*((?:RE|PP|D|H|T)\s*)?([1-9]\d{0,2}(?:[,\s]\d{3}){1,2}|[1-9]\d{4,7})(?:\s*([A-Z]\d?))?(?=\s|$|[.,;)])/i;
        const m = raw.match(pattern);
        if (!m) return null;
        if (requirePrefix && !m[1]) return null;
        const kind = (m[4] || "").toUpperCase();
        if (/^A\d?$/.test(kind)) return null;
        if (kind && !/^(?:[BC]\d?|[ES]|P\d?)$/.test(kind)) return null;
        const typePrefix = (m[2] || "").replace(/\s+/g, "").toUpperCase();
        const digits = m[3].replace(/[,\s]/g, "");
        if (/^00/.test(digits)) return null;
        return { value: "US" + typePrefix + digits + kind, raw: m[0].trim() };
      }
      const m = raw.match(/\bUS\s*((?:19|20)\d{2})\s*\/?\s*(\d{6,7})\s*(A\d)\b/i);
      if (!m) return null;
      return { value: ("US" + m[1] + m[2] + m[3]).toUpperCase(), raw: m[0].trim() };
    }
    if (country === "EP") {
      const m = raw.match(/\bEP\s*(\d(?:[\s,]*\d){5,8})\s*([AB]\d)\b/i);
      if (!m) return null;
      const kind = m[2].toUpperCase();
      if (granted !== kind.startsWith("B")) return null;
      return { value: "EP" + m[1].replace(/[\s,]/g, "") + kind, raw: m[0].trim() };
    }
    if (country === "WO") {
      if (granted) return null;
      const m = raw.match(/\bWO\s*((?:19|20)\d{2})\s*\/?\s*(\d{5,7})\s*(A\d)\b/i);
      if (!m) return null;
      return { value: ("WO" + m[1] + m[2] + m[3]).toUpperCase(), raw: m[0].trim() };
    }
    if (["GB", "CA", "AU"].includes(country)) {
      const re = new RegExp("\\b(" + country + ")\\s*(\\d(?:[\\s,]*\\d){5,9})(?:\\s*([ABC]\\d?))?\\b", "i");
      const m = raw.match(re);
      if (!m) return null;
      const kind = (m[3] || "").toUpperCase();
      if (granted && /^A\d?$/.test(kind)) return null;
      if (!granted && /^[BC]\d?$/.test(kind)) return null;
      return { value: country + m[2].replace(/[\s,]/g, "") + kind, raw: m[0].trim() };
    }
    return null;
  }

  function readOrganizations(blocks, code, label) {
    const entries = [];
    const newLabel = new RegExp("[;、\\s]+(?=" + label + ")");
    for (const block of blocks.filter(b => b.code === code)) {
      let current;
      for (const line of block.lines.flatMap(s => s.split(newLabel))) {
        let value = line;
        if (value.startsWith(label)) {
          current = [];
          entries.push(current);
          value = value.slice(label.length).replace(/^\s*:?\s*/, "");
        }
        if (!current) continue;
        const address = value.search(/(?:^|\s+)(?:地\s*址|邮\s*编|邮政编码)\s*:?/);
        const name = (address === -1 ? value : value.slice(0, address)).trim();
        if (name) current.push(name);
        if (address !== -1) current = null;
      }
    }
    const names = [...new Set(entries.map(parts => parts.join(" ")).filter(Boolean))];
    const ambiguous = entries.some(parts => parts.length > 1 || parts.some(s => /\p{Script=Han}\s+\p{Script=Han}/u.test(s)));
    return { value: names.join("；"), quote: names.map(s => "(" + code + ")" + label + " " + s).join(" · "), ambiguous };
  }

  function parseChinesePatent(pages, options = {}, firstPageNumber = 1) {
    const page = (pages?.[0] || "").split("\f")[0];
    // Some text layers put two labelled fields on the same physical line.
    const lines = page.normalize("NFKC").replace(/[ \t]+(?=\(\d{2}\)\s*\p{Script=Han})/gu, "\n")
      .split(/\r?\n/).map(normalize).filter(Boolean);
    const blocks = [];
    for (const line of lines) {
      const match = line.match(/^\((\d{2})\)\s*(.*)$/);
      if (match) blocks.push({ code: match[1], lines: [match[2]], heading: line });
      else if (blocks.length) blocks[blocks.length - 1].lines.push(line);
    }
    function read(code, label) {
      const block = blocks.find(b => b.code === code && label.test(b.lines[0]));
      if (!block) return null;
      const values = [block.lines[0].replace(label, "").replace(/^\s*:\s*/, "").trim(), ...block.lines.slice(1)].filter(Boolean);
      return { heading: block.heading, values };
    }
    const office = read("19", /^(?:中华人民共和国)?(?:国家知识产权局|专利局)/);
    const kind = read("12", /^(?:发明专利申请|发明专利|实用新型专利|外观设计专利)/);
    const numberField = read("10", /^(?:授权公告号|申请公布号|申请公开号)/);
    const name = read("54", /^(?:发明名称|实用新型名称|使用外观设计的产品名称|外观设计名称|产品名称)/);
    if (!office || !kind || !numberField || !name) return null;

    const granted = numberField.heading.includes("授权公告号");
    const isApplication = kind.heading.includes("专利申请");
    if (isApplication !== numberField.heading.includes("申请")) return null;
    const title = name.values.join(" ").replace(/(?<=\p{Script=Han}) +(?=\p{Script=Han})/gu, "").trim();
    if (!title || title.length > 250 || !/\p{Script=Han}/u.test(title)) return null;
    const fields = {}, evidence = {}, warnings = [];
    const where = options.source === "cache" ? "索引首段" : `第 ${firstPageNumber} 页`;
    function put(key, value, quote) {
      if (!value || (Array.isArray(value) && !value.length)) return;
      fields[key] = value;
      evidence[key] = where + " · " + quote;
    }
    put("title", title, name.heading + " " + name.values.join(" "));
    const authority = office.heading.replace(/^\(19\)\s*/, "");
    put("issuingAuthority", authority, office.heading);
    put("country", "CN", office.heading);
    put("language", "zh-CN", name.heading + " " + title);

    const application = read("21", /^专利申请号|^申请号/);
    const applicationText = application?.values[0] || "";
    const applicationID = applicationText.replace(/\s/g, "").toUpperCase();
    if (/^(?:CN)?(?:\d{12}|\d{8})\.[0-9X]$/.test(applicationID)) {
      put("applicationNumber", applicationID, application.heading + " · " + applicationText);
    }
    const filing = read("22", /^申请日/);
    if (filing) put("filingDate", dateISO(filing.values[0] || ""), filing.heading + " " + (filing.values[0] || ""));

    // The PDF worker sometimes returns the main number/date after the abstract,
    // separate from their labels. INID (65) and (56) may also cite other patents.
    // Only use a detached pair after the abstract when the stage and number agree.
    const dateField = granted ? read("45", /^授权公告日/) : read("43", /^(?:申请公布日|申请公开日)/);
    let number = publicationNumber(numberField.values[0] || "", granted);
    let published = dateISO(dateField?.values[0] || "");
    let numberQuote = numberField.heading + " " + (numberField.values[0] || "");
    let dateQuote = dateField ? dateField.heading + " " + (dateField.values[0] || "") : "";
    const abstract = blocks.find(b => b.code === "57" && /^摘要/.test(b.lines[0]));
    const detached = new Map();
    for (let i = 1; abstract && i < abstract.lines.length - 1; i++) {
      const id = publicationNumber(abstract.lines[i], granted);
      const date = dateISO(abstract.lines[i + 1]);
      const matchesHeader = number && id === number;
      const repeatedNumber = id && id === publicationNumber(abstract.lines[i + 2] || "", granted);
      const afterPageCounts = /^权利要求书\s*\d+\s*页/.test(abstract.lines[i - 1]);
      if (id && date && (matchesHeader || repeatedNumber || afterPageCounts)) {
        detached.set(id + "/" + date, { id, date, quote: abstract.lines[i] + " " + abstract.lines[i + 1] });
      }
    }
    if (detached.size === 1) {
      const [pair] = detached.values();
      if ((!number || pair.id === number) && (!published || pair.date === published)) {
        if (!number) { number = pair.id; numberQuote = numberField.heading + " · " + pair.quote; }
        if (!published && dateField) { published = pair.date; dateQuote = dateField.heading + " · " + pair.quote; }
      }
    }
    if (!number && !fields.applicationNumber) return null;
    put("patentNumber", number, numberQuote);
    if (granted) put("issueDate", published, dateQuote);

    const ownerLabel = granted ? "专利权人" : "申请人";
    const owners = readOrganizations(blocks, granted ? "73" : "71", ownerLabel);
    if (owners.ambiguous) warnings.push(ownerLabel + "栏内有未标明含义的空格或换行，已保留间隔，请核对名称与数量。");
    if (granted) put("assignee", owners.value, owners.quote);
    else {
      const extra = [], quotes = [];
      if (published) { extra.push("申请公布日: " + published); quotes.push(dateQuote); }
      if (owners.value) { extra.push("申请人: " + owners.value); quotes.push(owners.quote); }
      put("extra", extra.join("\n"), quotes.join(" · "));
    }
    const people = read("72", /^(?:发明人|设计人)/);
    if (people) {
      const names = people.values.join(" ").split(/[\s、,;]+/).filter(Boolean);
      const namePattern = /^(?:\p{Script=Han}{2,4}|\p{Script=Han}{1,12}(?:·\p{Script=Han}{1,12})+)$/u;
      if (names.length && names.every(s => namePattern.test(s) && !/(?:不公告|不公布|不公开|请求|代理人)/.test(s))) {
        put("inventors", names, people.heading + " · " + people.values.join(" "));
      }
    }
    if (abstract) {
      const absLines = [abstract.lines[0].replace(/^摘要\s*:?\s*/, "").trim()];
      for (const l of abstract.lines.slice(1)) {
        if (/^(?:权利要求书\s*\d+\s*页|说明书\s*\d+\s*页|CN\d{7,9}[A-Z]\d?$|\d{4}\.\d{2}\.\d{2}$)/.test(l)) break;
        absLines.push(l);
      }
      const absText = absLines.filter(Boolean).join(" ").replace(/(?<=\p{Script=Han}) +(?=\p{Script=Han})/gu, "").trim();
      if (absText.length >= 10 && absText.length <= 2500) {
        put("abstractNote", absText, abstract.heading);
      }
    }
    if (!number) warnings.push("未核实本件公告或公布号，请核对扉页。");
    if (!fields.inventors) warnings.push("未能可靠区分发明人或设计人姓名，请核对扉页。");
    return { fields, evidence, warnings };
  }

  function stripEnglishOrgLocation(entry) {
    let text = entry.trim().replace(/[;,.]+$/, "").trim();
    if (!text) return "";
    let cc = "";
    const countryTail = text.match(/^(.*?)\s*\(([A-Z]{2})\)\s*$/);
    if (countryTail) {
      text = countryTail[1].trim().replace(/,\s*$/, "");
      cc = countryTail[2];
    }
    else {
      const bracketCC = text.match(/^(.*?)\s*\[[A-Z]{2}\/[A-Z]{2}\].*$/);
      if (bracketCC) {
        text = bracketCC[1].trim().replace(/[;,]\s*$/, "");
        cc = "PCT";
      }
    }
    let hadState = false;
    const stateTail = text.match(/^(.*?),\s*([A-Z]{2})\s*$/);
    if (stateTail && (cc === "US" || (!cc && US_STATE_CODES.has(stateTail[2]))) && US_STATE_CODES.has(stateTail[2])) {
      text = stateTail[1].trim();
      hadState = true;
    }
    if (cc || hadState) {
      const cityTail = text.match(/^(.*?),\s*([^,]+)$/);
      if (cityTail && !CORPORATE_SUFFIX.test(cityTail[2].trim())) {
        text = cityTail[1].trim();
      }
    }
    return text.replace(/,\s*$/, "").trim();
  }

  function readEnglishOrganizations(blocks, code, labelPattern, hasColumns) {
    const rawEntries = [];
    const quotes = [];
    for (const block of blocks.filter(b => b.code === code)) {
      const firstVal = block.lines[0].replace(labelPattern, "").trim();
      const lines = [firstVal, ...block.lines.slice(1)].map(s => s.trim()).filter(Boolean);
      const assembled = [];
      let closed = false;
      for (const line of lines) {
        if (/^[\d\s.,;:/*-]+$/.test(line)) continue;
        if (closed) {
          if (line.length <= 4 || !/[A-Za-z]{2}/.test(line)) continue;
        }
        let chunk = line;
        if (!hasColumns) {
          const spill = chunk.match(/^(.*?\([A-Z]{2}\)\s*;?)\s+(.*)$/);
          if (spill && (/\bet\s+al\b/i.test(spill[2]) || /\d/.test(spill[2])) && !/\([A-Z]{2}\)/.test(spill[2])) {
            chunk = spill[1].trim();
          }
        }
        if (/^\([A-Z]{2}\)\s*;?$/.test(chunk) && assembled.length) {
          assembled[assembled.length - 1] += " " + chunk;
        }
        else if (assembled.length && !assembled[assembled.length - 1].endsWith(";") && !/\([A-Z]{2}\)\s*$/.test(assembled[assembled.length - 1])) {
          assembled[assembled.length - 1] += " " + chunk;
        }
        else {
          assembled.push(chunk);
        }
        const latest = assembled[assembled.length - 1];
        closed = /\([A-Z]{2}\)\s*$/.test(latest) && !latest.endsWith(";");
      }
      const joined = assembled.join(" ");
      if (joined) quotes.push(block.heading.split(":")[0] + ": " + joined);
      for (const part of joined.split(/\s*;\s*/)) {
        const org = stripEnglishOrgLocation(part);
        if (org && /[A-Za-z]{2}/.test(org)) rawEntries.push(org);
      }
    }
    const names = [...new Set(rawEntries)];
    return { value: names.join("; "), quote: quotes.join(" · ") };
  }

  function parseEnglishInventorEntry(entry) {
    let text = entry.trim().replace(/^and\s+/i, "").replace(/[;,.]+$/, "").trim();
    if (!text) return "";
    text = text.replace(/\s*(?:\([A-Z]{2}\)|\[[A-Z]{2}\/[A-Z]{2}\]).*$/, "").trim();
    text = text.replace(/,?\s+both\s+of\s+.+$/i, "").trim();
    const parts = text.split(",").map(s => s.trim()).filter(Boolean);
    if (!parts.length) return "";
    let candidate = "";
    const p0Tokens = parts[0].split(/\s+/).filter(Boolean);
    if (p0Tokens.length >= 2) {
      candidate = parts[0];
      if (parts.length >= 3 && /^(?:Jr\.?|Sr\.?|II|III|IV)$/i.test(parts[1])) {
        candidate = parts[0] + " " + parts[1];
      }
    }
    else if (parts.length >= 2 && p0Tokens.length === 1 && !US_STATE_CODES.has(parts[1])) {
      let surname = parts[0];
      if (surname.length > 1 && surname === surname.toUpperCase() && /[a-z]/.test(parts[1])) {
        surname = surname[0] + surname.slice(1).toLowerCase();
      }
      candidate = parts[1] + " " + surname;
    }
    else {
      return "";
    }
    candidate = candidate.replace(/\s+/g, " ").trim();
    if (candidate.length > 80) return "";
    if (/\b(?:Corporation|Corp|Inc|LLC|Ltd|Limited|Company|University|Institute|Hospital|Foundation|Assignee|Applicant|Notice|Disclaimer|Patent|Examiner|Attorney|Agent|Firm|et\s+al)\b/i.test(candidate)) {
      return "";
    }
    const personPattern = /^[\p{L}\p{M}][\p{L}\p{M}.'’‐‑-]*(?:\s+[\p{L}\p{M}.'’‐‑-]+){1,5}$/u;
    return personPattern.test(candidate) ? candidate : "";
  }

  function readEnglishInventors(blocks, hasColumns) {
    const inventorBlocks = blocks.filter(b => ["75", "76", "72"].includes(b.code) && (/^Inventors?\b/i.test(b.lines[0]) || ["75", "72"].includes(b.code)));
    if (!inventorBlocks.length) return null;
    const rawLines = [];
    const quotes = [];
    for (const block of inventorBlocks) {
      const first = block.lines[0].replace(/^Inventors?\s*:?\s*/i, "").trim();
      const lines = [first, ...block.lines.slice(1)].map(s => s.trim()).filter(Boolean);
      const hasCC = lines.some(s => /\([A-Z]{2}\)/.test(s));
      const kept = [];
      for (let line of lines) {
        if (!hasColumns) {
          const spill = line.match(/^(.*?\([A-Z]{2}\)\s*;?)\s+(.*)$/);
          if (spill && (/\bet\s+al\b/i.test(spill[2]) || /\d/.test(spill[2])) && !/\([A-Z]{2}\)/.test(spill[2])) {
            line = spill[1].trim();
          }
          if (/\bet\s+al\b/i.test(line) || /\*/.test(line)) continue;
          if (hasCC && !/,/.test(line) && !/\([A-Z]{2}\)/.test(line) && (/\s-\s/.test(line) || /\d/.test(line))) continue;
        }
        if (line) kept.push(line);
      }
      if (kept.length) {
        rawLines.push(...kept);
        quotes.push(block.heading.split(":")[0] + ": " + kept.join(" "));
      }
    }
    if (!rawLines.length) return null;
    const entries = rawLines.join(" ").split(/\s*;\s*/).map(s => s.trim()).filter(Boolean);
    const names = entries.map(parseEnglishInventorEntry);
    if (!names.length || names.some(n => !n)) return null;
    return { names: [...new Set(names)], quote: quotes.join(" · ") };
  }

  function parseEnglishPatent(pages, options = {}, firstPageNumber = 1) {
    const hasColumns = Boolean(options.columnPages?.[0]);
    let page = String((hasColumns ? options.columnPages[0] : pages?.[0]) || "").split("\f")[0];
    if (!page.trim()) return null;

    if (!hasColumns) {
      const claimsEnd = page.match(/\n\s*\d+\s+Claims?,\s+\d+\s+Drawing\s+Sheets?\b[^\n]*/i);
      if (claimsEnd) {
        page = page.slice(0, claimsEnd.index + claimsEnd[0].length);
      }
      else {
        const sheetBreak = page.search(/\n{2,}\s*(?:U\.?\s*S\.?\s+Patent\b|Sheet\s+\d+\s+of\s+\d+\b)/i);
        if (sheetBreak !== -1) page = page.slice(0, sheetBreak);
      }
    }

    page = page.normalize("NFKC")
      .replace(/[ \t]+(?=[([](?:10|11|12|19|21|22|30|43|45|51|52|54|56|57|58|60|62|63|65|71|72|73|74|75|76|\*)[)\]]\s*[A-Za-z*])/g, "\n");

    const usCitedRow = /\s+(?:(?:RE|PP|D|H|T)\s*)?\d{1,2}[,. ]\d{3}[,. ]\s*\d{3}\s+[A-Z]\d?\b.*$/;
    const usCitedOnly = /^(?:(?:RE|PP|D|H|T)\s*)?\d{1,2}[,. ]\d{3}[,. ]\s*\d{3}\s+[A-Z]\d?\b/;
    const refHeadingTail = /\s+(?:U\.S\. PATENT DOCUMENTS|FOREIGN PATENT DOCUMENTS|OTHER PUBLICATIONS|References Cited|Primary Examiner|Assistant Examiner)\b.*$/i;
    const stopBoundary = /^(?:\*\s*cited by examiner|Primary Examiner\b|Assistant Examiner\b|\d+\s+Claims?,\s+\d+\s+Drawing\s+Sheets?\b|See application file for complete search history\b|U\.S\. PATENT DOCUMENTS\b|FOREIGN PATENT DOCUMENTS\b|OTHER PUBLICATIONS\b|References Cited\b)/i;

    const rawLines = page.split(/\r?\n/).map(normalize);
    const lines = [];
    let pastHeader = false;
    for (let line of rawLines) {
      if (!line) {
        if (hasColumns) lines.push("");
        continue;
      }
      if (/^[([](?:54|75|76|72|73|71|21|22)[)\]]/.test(line)) pastHeader = true;
      if (!hasColumns && pastHeader && !/^[([](?:10|11|12|19|43|45|65)[)\]]/.test(line)) {
        if (usCitedOnly.test(line)) continue;
        line = line.replace(usCitedRow, "").replace(refHeadingTail, "").trim();
        if (!line) continue;
      }
      lines.push(line);
    }

    const blocks = [];
    const lineBlockCode = new Array(lines.length).fill(null);
    let current = null;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line) {
        current = null;
        continue;
      }
      const pre2001 = line.match(/^([A-Za-z][A-Za-z .]+?)\s+\[(19)\]$/);
      if (pre2001) {
        current = { code: "19", lines: [pre2001[1].trim()], heading: line, lineIndex: i };
        blocks.push(current);
        lineBlockCode[i] = "19";
        continue;
      }
      const inid = line.match(/^[([ ]*(\d{2}|\*)[)\]]\s*(.*)$/);
      if (inid) {
        current = { code: inid[1], lines: [inid[2]], heading: line, lineIndex: i };
        blocks.push(current);
        lineBlockCode[i] = inid[1];
        continue;
      }
      if (stopBoundary.test(line)) {
        current = null;
        lineBlockCode[i] = "STOP";
        continue;
      }
      if (current) {
        current.lines.push(line);
        lineBlockCode[i] = current.code;
      }
    }

    const kind12 = blocks.find(b => b.code === "12");
    const office19 = blocks.find(b => b.code === "19");
    let country = "", authority = "", granted = false, officeQuote = "";
    const k12Text = kind12?.lines[0] || "";
    const o19Text = office19?.lines[0] || "";

    if (/^United States (?:(?:Design|Plant) )?Patent\b(?!\s+Application)|^United States Statutory Invention Registration\b/i.test(k12Text)) {
      country = "US";
      authority = "United States Patent and Trademark Office";
      granted = true;
      officeQuote = kind12.heading;
    }
    else if (/^United States (?:(?:Design|Plant) )?Patent\b(?!\s+Application)/i.test(o19Text) && !kind12) {
      country = "US";
      authority = "United States Patent and Trademark Office";
      granted = true;
      officeQuote = office19.heading;
    }
    else if (/^(?:United States )?Patent Application Publication\b/i.test(k12Text) && (/^United States\b/i.test(o19Text) || blocks.some(b => (b.code === "10" || b.code === "11") && /\bUS\b/i.test(b.lines.join(" "))))) {
      country = "US";
      authority = "United States Patent and Trademark Office";
      granted = false;
      officeQuote = office19 ? office19.heading + " · " + kind12.heading : kind12.heading;
    }
    else if (/^EUROPEAN PATENT (SPECIFICATION|APPLICATION)\b/i.test(k12Text)) {
      country = "EP";
      authority = "European Patent Office";
      granted = /SPECIFICATION/i.test(k12Text);
      officeQuote = kind12.heading;
    }
    else if (/^INTERNATIONAL APPLICATION PUBLISHED UNDER THE PATENT COOPERATION TREATY\b/i.test(k12Text)) {
      country = "WO";
      authority = "World Intellectual Property Organization";
      granted = false;
      officeQuote = kind12.heading;
    }
    else if (/^(?:UK|British) Patent(?:\s+Application)?\b/i.test(k12Text)) {
      country = "GB";
      authority = "Intellectual Property Office";
      granted = !/Application/i.test(k12Text);
      officeQuote = kind12.heading;
    }
    else if (/^Canadian Patent(?:\s+Application)?\b/i.test(k12Text)) {
      country = "CA";
      authority = "Canadian Intellectual Property Office";
      granted = !/Application/i.test(k12Text);
      officeQuote = kind12.heading;
    }
    else if (/^Australian Patent(?:\s+Application)?\b/i.test(k12Text)) {
      country = "AU";
      authority = "IP Australia";
      granted = !/Application/i.test(k12Text);
      officeQuote = kind12.heading;
    }
    else {
      return null;
    }

    const titleBlock = blocks.find(b => b.code === "54");
    if (!titleBlock) return null;
    const titleLines = [
      titleBlock.lines[0].replace(/^(?:Title(?:\s+of\s+(?:the\s+)?Invention)?|Invention\s+Title)\s*:?\s*/i, "").trim(),
      ...titleBlock.lines.slice(1)
    ].filter(Boolean);
    const title = titleLines.join("\n").replace(/([a-z])-\n([a-z])/g, "$1$2").replace(/\n/g, " ").replace(/\s+/g, " ").trim();
    if (!title || title.length < 3 || title.length > 300 || !/[A-Za-z]{2}/.test(title)) return null;

    const numBlock = blocks.find(b => b.code === "10" || b.code === "11");
    if (numBlock) {
      if (granted && /\bPub(?:lication)?\.?\s*No\b|\bApplication\b/i.test(numBlock.heading)) return null;
      if (!granted && /\bPatent\s*(?:No|Number)\b/i.test(numBlock.heading)) return null;
    }
    const dateBlock = blocks.find(b => b.code === (granted ? "45" : "43"));

    const fields = {}, evidence = {}, warnings = [];
    const where = options.source === "cache" ? "索引首段" : `第 ${firstPageNumber} 页`;
    function put(key, value, quote) {
      if (!value || (Array.isArray(value) && !value.length)) return;
      fields[key] = value;
      evidence[key] = where + " · " + quote;
    }

    put("title", title, titleBlock.heading + (titleBlock.lines.length > 1 ? " " + titleBlock.lines.slice(1).join(" ") : ""));
    put("issuingAuthority", authority, officeQuote);
    put("country", country, officeQuote);
    put("language", "en", titleBlock.heading);

    const appBlock = blocks.find(b => b.code === "21");
    if (appBlock) {
      const appRaw = [
        appBlock.lines[0].replace(/^(?:International\s+)?(?:Appl?\.?\s*No\.?|Application\s+(?:No\.?|Number))\s*:?\s*/i, "").trim(),
        ...appBlock.lines.slice(1)
      ].filter(Boolean).join(" ");
      const appMatch = appRaw.match(/^(PCT\/[A-Z]{2}(?:19|20)?\d{2}\/\d{5,6}|\d{1,2}\/\d{3},\d{3}|\d{1,2}\/\d{6}|(?:[A-Z]{2}\s*)?\d{6,12}(?:\.\d)?)\b/i);
      if (appMatch) {
        const appID = appMatch[1].replace(/\s+/g, "").toUpperCase();
        put("applicationNumber", appID, appBlock.heading.split(":")[0] + ": " + appMatch[1]);
      }
    }

    const filingBlock = blocks.find(b => b.code === "22");
    if (filingBlock) {
      const filingText = [
        filingBlock.lines[0].replace(/^(?:International\s+)?(?:Filed|Filing\s+Date|Date\s+of\s+filing)\s*:?\s*/i, "").trim(),
        ...filingBlock.lines.slice(1)
      ].filter(Boolean).join(" ");
      const filingInfo = englishDateInfo(filingText);
      if (filingInfo) {
        put("filingDate", filingInfo.iso, filingBlock.heading.split(":")[0] + ": " + filingInfo.raw);
      }
    }

    let number = "";
    let numberQuote = "";
    if (numBlock) {
      const inlineText = [
        numBlock.lines[0].replace(/^(?:International\s+)?(?:Patent\s*(?:No\.?|Number)|Pub(?:lication)?\.?\s*(?:No\.?|Number))\s*:?\s*/i, "").trim(),
        ...numBlock.lines.slice(1)
      ].filter(Boolean).join(" ");
      const parsed = englishPublicationNumber(inlineText, country, granted, { requirePrefix: false });
      if (parsed) {
        number = parsed.value;
        numberQuote = numBlock.heading + (numBlock.lines.length > 1 ? " " + parsed.raw : "");
      }
      else {
        const start = Math.max(0, numBlock.lineIndex - 4);
        const end = Math.min(lines.length - 1, numBlock.lineIndex + 4);
        for (let i = start; i <= end; i++) {
          if (i === numBlock.lineIndex) continue;
          const code = lineBlockCode[i];
          if (code !== null && !HEADER_ONLY_INID.has(code)) continue;
          const detached = englishPublicationNumber(lines[i], country, granted, { requirePrefix: true });
          if (detached) {
            number = detached.value;
            numberQuote = numBlock.heading + " · " + detached.raw;
            break;
          }
        }
      }
    }

    let published = "";
    let dateQuote = "";
    if (dateBlock) {
      const inlineText = [
        dateBlock.lines[0].replace(/^(?:International\s+)?(?:Date\s+of\s+(?:Patent|Publication)|Pub(?:lication)?\.?\s*Date)\s*:?\s*/i, "").trim(),
        ...dateBlock.lines.slice(1)
      ].filter(Boolean).join(" ");
      const parsed = englishDateInfo(inlineText);
      if (parsed) {
        published = parsed.iso;
        dateQuote = dateBlock.heading.split(":")[0] + ": " + parsed.raw;
      }
      else {
        const start = Math.max(0, dateBlock.lineIndex - 4);
        const end = Math.min(lines.length - 1, dateBlock.lineIndex + 4);
        for (let i = start; i <= end; i++) {
          if (i === dateBlock.lineIndex) continue;
          const code = lineBlockCode[i];
          if (code !== null && !HEADER_ONLY_INID.has(code)) continue;
          const detached = englishDateInfo(lines[i]);
          if (detached) {
            published = detached.iso;
            dateQuote = dateBlock.heading + " · " + detached.raw;
            break;
          }
        }
      }
    }

    if (!number && !fields.applicationNumber) return null;
    put("patentNumber", number, numberQuote);
    if (granted) put("issueDate", published, dateQuote);

    const orgCode = granted ? "73" : "71";
    const orgLabel = granted ? /^(?:Assignees?|Proprietors?|Grantees?|Owners?)\s*:?\s*/i : /^Applicants?\s*:?\s*/i;
    const orgs = readEnglishOrganizations(blocks, orgCode, orgLabel, hasColumns);
    if (granted) {
      put("assignee", orgs.value, orgs.quote);
    }
    else {
      const extra = [], quotes = [];
      if (published) { extra.push("Publication Date: " + published); quotes.push(dateQuote); }
      if (orgs.value) { extra.push("Applicant: " + orgs.value); quotes.push(orgs.quote); }
      put("extra", extra.join("\n"), quotes.join(" · "));
    }

    const inventors = readEnglishInventors(blocks, hasColumns);
    if (inventors) put("inventors", inventors.names, inventors.quote);

    const abstractBlock = blocks.find(b => b.code === "57");
    if (abstractBlock) {
      const absLines = [
        abstractBlock.lines[0].replace(/^ABSTRACT\s*:?\s*/i, "").trim(),
        ...abstractBlock.lines.slice(1)
      ].filter(Boolean);
      const absText = absLines.join("\n").replace(/([a-z])-\n([a-z])/g, "$1$2").replace(/\n/g, " ").replace(/\s+/g, " ").trim();
      if (absText.length >= 20 && absText.length <= 2500) {
        put("abstractNote", absText, abstractBlock.heading.split(":")[0]);
      }
    }

    if (!number) warnings.push("未核实本件公告或公布号，请核对扉页。");
    if (!fields.inventors) warnings.push("未能可靠区分发明人或设计人姓名，请核对扉页。");
    return { fields, evidence, warnings };
  }

  function parsePages(pages, options = {}, firstPageNumber = 1) {
    return parseChinesePatent(pages, options, firstPageNumber) || parseEnglishPatent(pages, options, firstPageNumber);
  }

  return { parsePages };
})();

if (typeof module !== "undefined" && module.exports) module.exports = PatentMetadata;

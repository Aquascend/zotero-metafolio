/* global Zotero, Services, Components, IOUtils, ThesisMetadata, PatentMetadata, ArticleMetadata, ArticleImprint, APP_SHUTDOWN */
"use strict";

let menuID;
let chromeHandle;
let running = false;
let active = false;
const windowMenus = new Map();

const itemFields = {
    journalArticle: {
        title: "文章题名", authors: "作者", publicationTitle: "期刊名称", journalAbbreviation: "期刊缩写", date: "日期",
        volume: "卷", issue: "期", pages: "页码或文章号", DOI: "DOI", language: "语言", abstractNote: "摘要"
    },
    conferencePaper: {
        title: "文章题名", authors: "作者", proceedingsTitle: "会议录名称", conferenceName: "会议名称", date: "日期",
        pages: "页码", DOI: "DOI", place: "地点", language: "语言", abstractNote: "摘要"
    },
    preprint: {
        title: "文章题名", authors: "作者", repository: "预印本平台", archiveID: "预印本编号", date: "日期",
        DOI: "DOI", language: "语言", abstractNote: "摘要"
    },
    thesis: {
        title: "论文题名", authors: "作者", university: "授予单位", thesisType: "学位类型",
        date: "日期", language: "语言", place: "地点", DOI: "DOI", ISBN: "ISBN", abstractNote: "摘要"
    },
    patent: {
        title: "专利名称", inventors: "发明人", patentNumber: "专利文献号", applicationNumber: "申请号",
        filingDate: "申请日", issueDate: "授权公告日", assignee: "专利权人", country: "国家／地区",
        issuingAuthority: "公布机构", language: "语言", abstractNote: "摘要", extra: "其他著录事项"
    },
    report: {
        title: "报告题名", authors: "作者", institution: "发布机构", reportNumber: "报告编号",
        date: "日期", place: "地点", language: "语言", abstractNote: "摘要"
    }
};

function isEnglishLocale() {
    const loc = (typeof Zotero !== "undefined" && Zotero?.locale) ||
        (typeof Services !== "undefined" && Services?.locale?.appLocaleAsBCP47) || "";
    return /^en(?:$|[-_])/i.test(String(loc));
}

function isPDF(item) {
    return !!(item && !item.deleted && item.isPDFAttachment?.());
}

function canCreate(item) {
    return isPDF(item) && item.isTopLevelItem() && item.isEditable();
}

function resolvePDFTargets(items) {
    const seen = new Set();
    const targets = [];
    for (const item of items || []) {
        if (!item || item.deleted) continue;
        let attachment = null;
        if (isPDF(item)) {
            attachment = item;
        }
        else if (item.isRegularItem?.()) {
            const ids = item.getAttachments?.() || [];
            const pdfs = ids.map(id => Zotero.Items.get?.(id)).filter(isPDF);
            const isSupplement = pdf => /(?:^|[\s._-])(?:supplement(?:al|ary)?|supporting[\s._-]+info(?:rmation)?|appendix|si)(?:$|[\s._-])/i.test(pdf.attachmentFilename || pdf.getField?.("title") || "");
            attachment = pdfs.find(pdf => !isSupplement(pdf)) || pdfs[0] || null;
        }
        if (attachment && !seen.has(attachment.id)) {
            seen.add(attachment.id);
            targets.push(attachment);
        }
    }
    return targets;
}

async function getParentTarget(attachment) {
    if (!attachment?.parentID) return null;
    const parent = Zotero.Items.get?.(attachment.parentID) || await Zotero.Items.getAsync?.(attachment.parentID) || null;
    if (!parent || parent.deleted) return null;
    if (parent.isRegularItem && !parent.isRegularItem()) return null;
    return parent;
}

function allFieldKeys() {
    return [...new Set(Object.values(itemFields).flatMap(labels =>
        Object.keys(labels).filter(key => !["authors", "inventors"].includes(key))
    ))];
}

function snapshotParent(parent) {
    if (!parent) return null;
    const fields = {};
    for (const name of allFieldKeys()) {
        try {
            const value = parent.getField?.(name);
            if (typeof value === "string" && value.trim()) fields[name] = value.trim();
        }
        catch (_error) {
            // Field may not apply to the existing itemType.
        }
    }
    const rawCreators = parent.getCreatorsJSON?.() || parent.getCreators?.() || [];
    const creators = rawCreators.map(creator => creator.name
        ? { creatorType: creator.creatorType || "author", name: creator.name }
        : { creatorType: creator.creatorType || "author", firstName: creator.firstName || "", lastName: creator.lastName || "" });
    return {
        id: parent.id,
        itemType: parent.itemType,
        editable: typeof parent.isEditable === "function" ? !!parent.isEditable() : true,
        fields,
        creators
    };
}

function isCoverLeaf(page) {
    const text = String(page || "").trim();
    if (!text) return true;
    if (text.length > 500) return false;
    return /(?:downloaded from|provided by|see discussions, stats, and author profiles|researchgate|courtesy of|all rights reserved|this article was downloaded by)/i.test(text) &&
        !/\babstract\b|^\(\d{2}\)|^\s*(?:摘\s*要|中图分类号)/im.test(text);
}

function cleanMetadataTitle(rawTitle) {
    const t = String(rawTitle || "").normalize("NFKC").replace(/\s+/g, " ").trim();
    if (!t || t.length < 6 || t.length > 250) return "";
    if (/^(?:untitled|document\d*|microsoft word|powerpoint|slide\s*\d+|doi\s*:|https?:\/\/|\d+)$/i.test(t)) return "";
    if (/\.(?:pdf|docx?|pptx?|tex|dvi|ps|indd|pages)$/i.test(t)) return "";
    if (/^Microsoft Word\s*-/i.test(t)) return "";
    return t;
}

function parsePreprint(pages, options = {}, firstPageNumber = 1) {
    const raw = String(pages?.[0] || "");
    const lines = raw.normalize("NFKC").split(/\r?\n/).map(s => s.replace(/\s+/g, " ").trim()).filter(Boolean);
    if (!lines.length) return null;
    const where = options.source === "cache" ? `索引片段 ${firstPageNumber}` : `第 ${firstPageNumber} 页`;
    const fields = {}, evidence = {}, warnings = [];
    const put = (key, value, quote) => {
        if (!value || (Array.isArray(value) && !value.length)) return;
        fields[key] = value;
        evidence[key] = where + " · " + quote;
    };

    const arxivLine = lines.slice(0, 25).find(s => /\barXiv\s*:\s*\d{4}\.\d{4,5}(?:v\d+)?\b/i.test(s));
    if (arxivLine) {
        const m = arxivLine.match(/\b(arXiv\s*:\s*(\d{4}\.\d{4,5}(?:v\d+)?))(?:\s*\[([^\]]+)\])?(?:\s+(\d{1,2}\s+[A-Za-z]+\s+((?:19|20)\d{2})))?/i);
        if (m) {
            put("repository", "arXiv", arxivLine);
            put("archiveID", "arXiv:" + m[2], arxivLine);
            const baseId = m[2].replace(/v\d+$/i, "");
            put("DOI", "10.48550/arXiv." + baseId, arxivLine);
            if (m[5]) put("date", m[5], arxivLine);
            else {
                const yy = Number(m[2].slice(0, 2));
                const mm = m[2].slice(2, 4);
                if (Number(mm) >= 1 && Number(mm) <= 12) put("date", (yy >= 90 ? "19" : "20") + m[2].slice(0, 2) + "-" + mm, arxivLine);
            }
            const idx = lines.indexOf(arxivLine);
            const candStart = idx <= 2 ? idx + 1 : 0;
            const titleLines = [];
            for (let i = candStart; i < Math.min(candStart + 5, lines.length); i++) {
                const l = lines[i];
                if (/^(?:abstract|keywords|preprint|arXiv:)/i.test(l)) break;
                if (titleLines.length && /,|\band\b|@|university|institute|department/i.test(l)) break;
                titleLines.push(l);
                if (titleLines.join(" ").length > 20 && /[.?!]$/.test(l)) break;
            }
            const title = titleLines.join(" ").trim();
            if (title.length >= 6 && title.length <= 260) put("title", title, title);
            put("language", /\p{Script=Han}{6}/u.test(raw) ? "zh-CN" : "en", title || arxivLine);
            warnings.push("已识别为 arXiv 预印本，请核对题名、作者与版本号。");
            return { fields, evidence, warnings, itemType: "preprint" };
        }
    }

    const bioLine = lines.slice(0, 25).find(s => /\b(bioRxiv|medRxiv)\s+preprint\b/i.test(s) || /10\.1101\/\d{4}\.\d{2}\.\d{2}\.\d{6,}/i.test(s));
    if (bioLine && lines.slice(0, 25).some(s => /bioRxiv|medRxiv|not certified by peer review/i.test(s))) {
        const repoM = lines.slice(0, 25).map(s => s.match(/\b(bioRxiv|medRxiv)\b/i)).find(Boolean);
        const doiM = lines.slice(0, 30).map(s => s.match(/(10\.1101\/[\d.]+)/)).find(Boolean);
        if (repoM && doiM) {
            const repo = /^med/i.test(repoM[1]) ? "medRxiv" : "bioRxiv";
            put("repository", repo, repoM[0]);
            put("DOI", doiM[1], doiM[0]);
            const dateM = doiM[1].match(/10\.1101\/((?:19|20)\d{2})\.(\d{2})\.(\d{2})\./);
            if (dateM) put("date", `${dateM[1]}-${dateM[2]}-${dateM[3]}`, doiM[0]);
            const cleanMetaTitle = cleanMetadataTitle(options.metadata?.Title);
            if (cleanMetaTitle) put("title", cleanMetaTitle, "PDF 文档属性 Title");
            put("language", "en", repoM[0]);
            warnings.push(`已识别为 ${repo} 预印本，请核对题名与作者。`);
            return { fields, evidence, warnings, itemType: "preprint" };
        }
    }
    return null;
}

function fallbackPrefill(pages, options = {}, firstPageNumber = 1) {
    const raw = String(pages?.[0] || "");
    const lines = raw.normalize("NFKC").split(/\r?\n/).map(s => s.replace(/\s+/g, " ").trim()).filter(Boolean);
    const where = options.source === "cache" ? `索引片段 ${firstPageNumber}` : `第 ${firstPageNumber} 页`;
    const fields = {}, evidence = {};

    const preRefLines = [];
    for (const l of lines) {
        if (/^(?:references|bibliography|参考文献)$/i.test(l)) break;
        preRefLines.push(l);
    }
    const dois = new Map();
    for (const l of preRefLines) {
        for (const m of l.matchAll(/\b(10\.\d{4,9}\/[^\s"'<>\])},;]+)/g)) {
            const cleaned = m[1].replace(/[.;,]+$/, "");
            if (cleaned.length >= 9 && !dois.has(cleaned.toLowerCase())) {
                dois.set(cleaned.toLowerCase(), { doi: cleaned, line: l });
            }
        }
    }
    if (dois.size === 1) {
        const [{ doi, line }] = dois.values();
        fields.DOI = doi;
        evidence.DOI = where + " · " + line;
    }

    const metaTitle = cleanMetadataTitle(options.metadata?.Title);
    if (metaTitle) {
        fields.title = metaTitle;
        evidence.title = "PDF 文档属性 · Title: " + metaTitle;
    }

    const yearLine = preRefLines.slice(0, 40).find(s => /(?:©|copyright|published|received|accepted)\b.{0,30}\b((?:19|20)\d{2})\b/i.test(s));
    if (yearLine) {
        const ym = yearLine.match(/(?:©|copyright|published|received|accepted)\b.{0,30}\b((?:19|20)\d{2})\b/i);
        if (ym) {
            fields.date = ym[1];
            evidence.date = where + " · " + yearLine;
        }
    }

    if (!Object.keys(fields).length) return null;
    const hanCount = (raw.match(/\p{Script=Han}/gu) || []).length;
    const latinCount = (raw.match(/[A-Za-z]{3,}/g) || []).length;
    if (hanCount >= 8) {
        fields.language = "zh-CN";
        evidence.language = where + " · 正文语种推断";
    }
    else if (latinCount >= 8) {
        fields.language = "en";
        evidence.language = where + " · 正文语种推断";
    }
    return {
        itemType: null,
        fields,
        evidence,
        warnings: ["未命中已知出版商模板，已从首页与文档属性兜底预填部分字段（置信度较低），请对照原文核对并选择文献类型。"]
    };
}

function recognize(pages, options = {}) {
    // An image-only, blank, or short download-watermark cover leaf can precede the printed cover.
    // Index fragments don't guarantee physical page boundaries.
    const offset = options.source === "pdf" && pages.length > 1 && isCoverLeaf(pages[0]) ? 1 : 0;
    const front = offset ? pages.slice(offset) : pages;
    const columnFront = Array.isArray(options.columnPages)
        ? (offset ? options.columnPages.slice(offset) : options.columnPages)
        : null;
    const patent = PatentMetadata.parsePages(front, { ...options, columnPages: columnFront }, offset + 1);
    if (patent) return { ...patent, itemType: "patent" };
    const thesis = ThesisMetadata.parsePages(pages, options);
    if (thesis.fields.title) return { ...thesis, itemType: "thesis" };
    const article = ArticleMetadata.parsePages(front, { ...options, columnPages: columnFront }, offset + 1);
    const imprint = ArticleImprint.parse(front, options.metadata, offset + 1);
    const result = ArticleImprint.combine(article, imprint);
    if (result) {
        if (!result.fields.authors?.length && !result.warnings.some(s => s.includes("作者"))) {
            result.warnings.push("未能完整核实署名，请对照原文填写作者。");
        }
        return { ...result, itemType: "journalArticle" };
    }
    const preprint = parsePreprint(front, options, offset + 1);
    if (preprint) return preprint;
    const fallback = fallbackPrefill(front, options, offset + 1);
    if (fallback) return fallback;
    return { itemType: null, fields: {}, evidence: {},
        warnings: ["未能从这些页面确认期刊文章、预印本、学位论文或中英文专利。可展开原文检查文字是否完整。"] };
}

function pagesFromRecognizer(data) {
    // In Zotero 7–11 each page contains blocks of lines. Each word carries its
    // text and its own space-after flag, including for mixed CJK/Latin text.
    return (data?.pages || []).map(page => {
        const lines = page[2]?.[0]?.[0]?.[0]?.[4] || [];
        return lines.map(line => line[0].map(word =>
            word[13] + (word[5] ? " " : "")
        ).join("").trim()).join("\n");
    });
}

function columnPagesFromRecognizer(data) {
    let hasCoords = false;
    const pages = (data?.pages || []).map(page => {
        const width = Number(page?.[0]) || 0;
        const rawLines = page?.[2]?.[0]?.[0]?.[0]?.[4] || [];
        const pageHasCoords = width > 0 && rawLines.some(line =>
            (line?.[0] || []).some(word => Number(word?.[2]) > Number(word?.[0]) && Number(word?.[2]) > 0)
        );
        if (!pageHasCoords) return "";
        hasCoords = true;
        const mid = width * 0.5;
        const gutterMargin = width * 0.045;
        const minGap = Math.max(10, width * 0.018);
        const joinWords = words => words.map(word => word[13] + (word[5] ? " " : "")).join("").trim();
        const out = [];
        let left = [];
        let right = [];
        const flush = () => {
            if (left.length) out.push(...left);
            if (left.length && right.length) out.push("");
            if (right.length) out.push(...right);
            left = [];
            right = [];
        };
        for (const entry of rawLines) {
            const words = (entry?.[0] || []).filter(word => typeof word?.[13] === "string" && word[13].length);
            if (!words.length) continue;
            if (words.every(word => (word[0] + word[2]) / 2 < mid)) {
                left.push(joinWords(words));
                continue;
            }
            if (words.every(word => (word[0] + word[2]) / 2 >= mid)) {
                right.push(joinWords(words));
                continue;
            }
            let bestIdx = -1;
            let bestGap = -1;
            for (let i = 1; i < words.length; i++) {
                const prev = words[i - 1];
                const next = words[i];
                if (prev[2] <= mid + gutterMargin && next[0] >= mid - gutterMargin) {
                    const gap = next[0] - prev[2];
                    if (gap > bestGap) {
                        bestGap = gap;
                        bestIdx = i;
                    }
                }
            }
            if (bestIdx > 0 && bestGap >= minGap) {
                left.push(joinWords(words.slice(0, bestIdx)));
                right.push(joinWords(words.slice(bestIdx)));
            }
            else {
                flush();
                out.push(joinWords(words));
            }
        }
        flush();
        return out.join("\n").trim();
    });
    return hasCoords ? pages : null;
}

async function readFrontMatter(item) {
    let filePresent = false;
    try {
        const path = await item.getFilePathAsync();
        filePresent = !!path && await IOUtils.exists(path);
        if (filePresent) {
            const raw = await Zotero.PDFWorker.getRecognizerData(item.id, true);
            const pages = pagesFromRecognizer(raw);
            if (pages.some(page => page.trim())) {
                const columnPages = columnPagesFromRecognizer(raw);
                return { pages, columnPages, metadata: raw.metadata, source: "pdf", notice: `来源为原 PDF 的前 ${pages.length} 页及其文档属性。` };
            }
        }
    }
    catch (error) {
        Zotero.debug(`MetaFolio: PDF extraction for ${item.key}: ${error}`);
    }

    const cache = Zotero.FullText.getItemCacheFile(item).path;
    if (await IOUtils.exists(cache)) {
        const text = await Zotero.File.getContentsAsync(cache, "utf-8", 48000);
        const pages = text.slice(0, 16000).split("\f").slice(0, 5);
        if (pages.some(page => page.trim())) {
            const reason = filePresent ? "原 PDF 未能提取出封面文字" : "本机找不到原 PDF";
            return { pages, source: "cache", notice: `${reason}。以下为本机全文索引的开头，片段编号仅用于核对缓存。` };
        }
    }
    throw new Error(filePresent ? "PDF 和全文索引均没有可读的封面文字。扫描件可以先做文字识别（OCR）。" :
        "本机找不到原 PDF，也没有可读的全文索引。请先在 Zotero 中定位或下载原文件。");
}

function asCreators(type, fields) {
    const isPatent = type === "patent";
    const creatorType = isPatent ? "inventor" : "author";
    return ((isPatent ? fields.inventors : fields.authors) || []).map(name => {
        if (fields.authorMode === "single" || !/[\s,]/u.test(name)) {
            return { creatorType, name };
        }
        const family = name.match(/^([^,]+?)\s+((?:van (?:den|der|de)|de (?:la|los|las))\s+\p{Lu}[\p{L}\p{M}'’‐‑-]*)$/iu);
        if (family) return { creatorType, firstName: family[1], lastName: family[2] };
        const initials = name.match(/^((?:\p{Lu}\.\s*)+)\s+([^,]+)$/u);
        if (initials) {
            return { creatorType, firstName: initials[1].trim(), lastName: initials[2] };
        }
        if (Zotero.Utilities?.cleanAuthor) {
            return Zotero.Utilities.cleanAuthor(name, creatorType, name.includes(","));
        }
        const comma = name.indexOf(",");
        if (comma >= 0) {
            return { creatorType, firstName: name.slice(comma + 1).trim(), lastName: name.slice(0, comma).trim() };
        }
        const split = name.match(/^(.+?)\s+([^\s]+)$/u);
        return split ? { creatorType, firstName: split[1].trim(), lastName: split[2].trim() } : { creatorType, name };
    });
}

function applyFieldsToItem(target, type, fields, { clearEmpty = false, existingExtra = "" } = {}) {
    const extraIdentifiers = [];
    for (const name of Object.keys(itemFields[type])) {
        if (["authors", "inventors"].includes(name)) continue;
        const value = fields[name]?.trim() || "";
        if (!value && !clearEmpty) continue;
        if (type === "thesis" && ["DOI", "ISBN"].includes(name)) {
            const id = Zotero.ItemFields?.getID?.(name);
            if (!id || !Zotero.ItemFields?.isValidForType?.(id, target.itemTypeID)) {
                if (value) extraIdentifiers.push(`${name}: ${value}`);
                continue;
            }
        }
        try {
            target.setField(name, value);
        }
        catch (error) {
            if (value) throw error;
        }
    }
    if (type === "thesis" && (extraIdentifiers.length || clearEmpty)) {
        const preserved = existingExtra.split(/\r?\n/)
            .filter(line => line.trim() && !/^(?:DOI|ISBN)\s*:/i.test(line.trim()));
        const merged = [...preserved, ...extraIdentifiers].join("\n");
        if (merged || existingExtra) target.setField("extra", merged);
    }
    target.setCreators(fields.creators || []);
}

async function createParent(attachmentID, type, fields) {
    if (!Object.hasOwn(itemFields, type)) throw new Error("请选择支持的文献类型。");
    if (!fields.title?.trim()) throw new Error("题名为空，请先核对。");
    return Zotero.DB.executeTransaction(async () => {
        // A sync, another recognizer or another window may have touched the
        // item since the review window opened. Check inside the transaction.
        const item = await Zotero.Items.getAsync(attachmentID);
        if (!canCreate(item)) throw new Error("附件已移动、已归入父条目，或当前文库不可编辑。");

        const parent = new Zotero.Item(type);
        parent.libraryID = item.libraryID;
        applyFieldsToItem(parent, type, fields);
        parent.setCollections(item.getCollections());
        await parent.save();
        item.parentID = parent.id;
        await item.save();
        return parent;
    });
}

async function updateParent(attachmentID, parentID, type, fields) {
    if (!Object.hasOwn(itemFields, type)) throw new Error("请选择支持的文献类型。");
    if (!fields.title?.trim()) throw new Error("题名为空，请先核对。");
    return Zotero.DB.executeTransaction(async () => {
        const item = await Zotero.Items.getAsync(attachmentID);
        const parent = await Zotero.Items.getAsync(parentID);
        if (!isPDF(item) || item.parentID !== parentID || !item.isEditable() ||
                !parent || parent.deleted || (parent.isRegularItem && !parent.isRegularItem()) || !parent.isEditable()) {
            throw new Error("附件或父条目已移动，或当前文库不可编辑。");
        }
        if (parent.itemType !== type) {
            const typeID = Zotero.ItemTypes?.getID?.(type);
            if (typeof parent.setType === "function" && typeID) parent.setType(typeID);
            else parent.itemType = type;
        }
        try {
            if (parent.getField?.("libraryCatalog") === "Zotero") {
                parent.setField("libraryCatalog", "");
            }
        }
        catch (_error) {
            // Ignore when libraryCatalog is not supported on the item type.
        }
        let existingExtra = "";
        try {
            existingExtra = parent.getField?.("extra") || "";
        }
        catch (_error) {
            existingExtra = "";
        }
        applyFieldsToItem(parent, type, fields, { clearEmpty: true, existingExtra });
        await parent.save();
        return parent;
    });
}

async function reviewAttachments(win, items) {
    if (running || !active) return;
    running = true;
    const selected = resolvePDFTargets(items);
    try {
        for (let index = 0; index < selected.length; ) {
            if (!active || win.closed) break;
            const item = selected[index];
            const filename = item.attachmentFilename || item.getField("title") || item.key;
            try {
                const input = await readFrontMatter(item);
                if (!active || win.closed) break;
                const result = recognize(input.pages, { filename, source: input.source, metadata: input.metadata, columnPages: input.columnPages });
                const parent = await getParentTarget(item);
                const existing = snapshotParent(parent);
                const mode = canCreate(item) ? "create"
                    : isPDF(item) && item.isEditable() && existing?.editable ? "update"
                    : "preview";
                const editable = mode !== "preview";
                const initialType = result.itemType || (Object.hasOwn(itemFields, existing?.itemType) ? existing.itemType : "journalArticle");
                const recognizedCreators = asCreators(initialType, result.fields);
                const creators = recognizedCreators.length ? recognizedCreators : mode === "update" ? (existing?.creators || []) : [];
                const locale = isEnglishLocale() ? "en" : "zh-CN";
                const review = {
                    filename, input, result, editable, mode, existing, locale,
                    itemTypes: itemFields, itemType: initialType,
                    labels: itemFields[initialType], creators,
                    position: index + 1, total: selected.length, action: "stop"
                };
                win.openDialog("chrome://metafolio/content/review.xhtml", "",
                    "chrome,dialog,centerscreen,modal,resizable,width=860,height=680", review);
                if (review.action === "stop" || !active || win.closed) break;
                if (review.action === "prev") {
                    if (index > 0) index--;
                    continue;
                }
                if (editable && review.action === "save") {
                    const targetType = review.itemType || initialType;
                    const saved = mode === "create"
                        ? await createParent(item.id, targetType, review.fields)
                        : await updateParent(item.id, existing.id, targetType, review.fields);
                    if (selected.length === 1) await win.ZoteroPane.selectItem(saved.id);
                }
                index++;
            }
            catch (error) {
                Zotero.logError(error);
                if (active && !win.closed) {
                    Services.prompt.alert(win, "书目拾页", filename + "\n\n" + error.message);
                }
                index++;
            }
        }
    }
    finally {
        running = false;
    }
}

function attachWindowMenu(win) {
    if (!win?.document || windowMenus.has(win)) return;
    const popup = win.document.getElementById("zotero-itemmenu");
    if (!popup) return;
    const menuitem = win.document.createXULElement
        ? win.document.createXULElement("menuitem")
        : win.document.createElement("menuitem");
    menuitem.id = "metafolio-review-menuitem";
    menuitem.setAttribute("label", isEnglishLocale() ? "Extract PDF Metadata with MetaFolio…" : "用书目拾页识别 PDF 题录…");
    const onShowing = event => {
        if (event.target !== popup) return;
        const items = win.ZoteroPane?.getSelectedItems?.() || [];
        menuitem.hidden = resolvePDFTargets(items).length === 0;
        menuitem.disabled = running;
    };
    const onCommand = () => {
        const items = win.ZoteroPane?.getSelectedItems?.() || [];
        reviewAttachments(win, items).catch(error => Zotero.logError(error));
    };
    popup.addEventListener("popupshowing", onShowing);
    menuitem.addEventListener("command", onCommand);
    popup.append(menuitem);
    windowMenus.set(win, { popup, menuitem, onShowing, onCommand });
}

function detachWindowMenu(win) {
    const entry = windowMenus.get(win);
    if (!entry) return;
    entry.popup.removeEventListener("popupshowing", entry.onShowing);
    entry.menuitem.removeEventListener("command", entry.onCommand);
    entry.menuitem.remove();
    windowMenus.delete(win);
}

async function startup({ id, resourceURI, rootURI }) {
    if (!rootURI && resourceURI) rootURI = resourceURI.spec;
    const aom = Components.classes["@mozilla.org/addons/addon-manager-startup;1"]
        .getService(Components.interfaces.amIAddonManagerStartup);
    chromeHandle = aom.registerChrome(Services.io.newURI(rootURI + "manifest.json"),
        [["content", "metafolio", "./"]]);
    Services.scriptloader.loadSubScript(rootURI + "parser.js", this);
    Services.scriptloader.loadSubScript(rootURI + "patent-parser.js", this);
    Services.scriptloader.loadSubScript(rootURI + "article-parser.js", this);
    Services.scriptloader.loadSubScript(rootURI + "article-imprint.js", this);
    active = true;
    if (Zotero.initializationPromise) await Zotero.initializationPromise;
    if (!active) return;
    if (Zotero.MenuManager?.registerMenu) {
        menuID = Zotero.MenuManager.registerMenu({
            menuID: "metafolio-review", pluginID: id, target: "main/library/item",
            menus: [{
                menuType: "menuitem",
                onShowing(_event, context) {
                    context.menuElem.setAttribute("label", isEnglishLocale() ? "Extract PDF Metadata with MetaFolio…" : "用书目拾页识别 PDF 题录…");
                    context.setVisible(resolvePDFTargets(context.items).length > 0);
                    context.setEnabled(!running);
                },
                onCommand(event, context) {
                    const win = event.target.ownerGlobal;
                    reviewAttachments(win, context.items).catch(error => Zotero.logError(error));
                }
            }]
        });
    }
    else {
        for (const win of Zotero.getMainWindows?.() || []) attachWindowMenu(win);
    }
}

function shutdown(_data, reason) {
    active = false;
    if (typeof APP_SHUTDOWN !== "undefined" && reason === APP_SHUTDOWN) return;
    if (menuID && Zotero.MenuManager?.unregisterMenu) {
        Zotero.MenuManager.unregisterMenu(menuID);
        menuID = null;
    }
    for (const win of [...windowMenus.keys()]) detachWindowMenu(win);
    if (chromeHandle) chromeHandle.destruct();
    chromeHandle = null;
}

function install() {}
function uninstall() {}
function onMainWindowLoad({ window } = {}) {
    if (active && !Zotero.MenuManager?.registerMenu) attachWindowMenu(window);
}
function onMainWindowUnload({ window } = {}) {
    detachWindowMenu(window);
}

"use strict";

function mergeExtraLines(existingExtra, recognizedExtra) {
    const newLines = String(recognizedExtra || "").split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    const oldLines = String(existingExtra || "").split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    if (!oldLines.length) return newLines.join("\n");
    if (!newLines.length) return oldLines.join("\n");
    const newKeys = new Set(newLines.map(line => {
        const m = line.match(/^([^:：]+)\s*[:：]/);
        return m ? m[1].trim().toLowerCase() : "";
    }).filter(Boolean));
    const newSet = new Set(newLines.map(line => line.toLowerCase()));
    const preserved = oldLines.filter(line => {
        if (newSet.has(line.toLowerCase())) return false;
        const m = line.match(/^([^:：]+)\s*[:：]/);
        if (m && newKeys.has(m[1].trim().toLowerCase())) return false;
        return true;
    });
    return [...preserved, ...newLines].join("\n");
}

function parseCreatorInput(raw, creatorType) {
    const name = raw.trim();
    const comma = name.search(/[,，]/u);
    if (comma >= 0) {
        const lastName = name.slice(0, comma).trim();
        const firstName = name.slice(comma + 1).trim();
        return { creatorType, firstName, lastName };
    }
    if (!/\s/u.test(name) || /\p{Script=Han}/u.test(name)) {
        return { creatorType, name };
    }
    if (/\b(?:University|Institute|Laboratory|Department|Corporation|Corp\.?|Inc\.?|LLC|Ltd\.?|Limited|Company|Committee|Group|Consortium|Hospital|Center|Centre|Foundation|Association|Society|Press|Agency|Ministry)\b/i.test(name)) {
        return { creatorType, name };
    }
    const family = name.match(/^([^,]+?)\s+((?:van (?:den|der|de)|de (?:la|los|las)|von|van|der|del|da|di)\s+\p{Lu}[\p{L}\p{M}'’‐‑-]*)$/iu);
    if (family) return { creatorType, firstName: family[1].trim(), lastName: family[2].trim() };
    const initials = name.match(/^((?:\p{Lu}\.\s*)+)\s+([^,]+)$/u);
    if (initials) return { creatorType, firstName: initials[1].trim(), lastName: initials[2].trim() };
    const split = name.match(/^(.+?)\s+([^\s]+)$/u);
    return split ? { creatorType, firstName: split[1].trim(), lastName: split[2].trim() } : { creatorType, name };
}

const I18N = {
    zh: {
        windowTitle: "书目拾页 · 核对题录",
        typeNames: {
            journalArticle: "期刊文章",
            conferencePaper: "会议论文",
            preprint: "预印本",
            thesis: "学位论文",
            patent: "专利",
            report: "报告"
        },
        readOnly: "只读预览。",
        updatePrefix: "更新现有条目 · ",
        unmatchedPrefix: "未自动匹配类型 · ",
        updateBtn: "更新条目",
        createBtn: "创建条目",
        closeBtn: "关闭",
        cancelBtn: "取消",
        stopBatchBtn: "结束本批",
        prevBtn: "上一份",
        skipBtn: "下一份",
        position: (pos, total) => `第 ${pos} 篇，共 ${total} 篇`,
        itemTypeLabel: "文献类型",
        creatorPlaceholder: "每行一人，未识别可手动填写",
        creatorHelp: "每行一人。中文直接填写姓名；西文支持「姓, 名」或「名 姓」。",
        datePlaceholder: "未识别，可手动输入（如 2025-10-26 或 2025）",
        fieldPlaceholder: "未识别，可手动填写",
        originalPrefix: "原值：",
        restoreBtn: "恢复原值",
        existingEvidence: "原条目已有值 · ",
        evidenceSummary: "查看字段依据",
        pagesSummary: "查看提取的原文",
        cachePage: i => `索引片段 ${i}`,
        pdfPage: i => `PDF 第 ${i} 页`,
        emptyPage: "（本页没有可提取的文字）"
    },
    en: {
        windowTitle: "MetaFolio · Review Metadata",
        typeNames: {
            journalArticle: "Journal Article",
            conferencePaper: "Conference Paper",
            preprint: "Preprint",
            thesis: "Thesis",
            patent: "Patent",
            report: "Report"
        },
        fieldLabels: {
            title: "Title", authors: "Authors", inventors: "Inventors",
            publicationTitle: "Publication", journalAbbreviation: "Journal Abbr",
            proceedingsTitle: "Proceedings", conferenceName: "Conference",
            repository: "Repository", archiveID: "Archive ID",
            university: "University", thesisType: "Thesis Type",
            institution: "Institution", reportNumber: "Report No.",
            patentNumber: "Patent No.", applicationNumber: "Application No.",
            filingDate: "Filing Date", issueDate: "Issue Date",
            assignee: "Assignee", country: "Country", issuingAuthority: "Authority",
            date: "Date", volume: "Volume", issue: "Issue", pages: "Pages",
            DOI: "DOI", ISBN: "ISBN", place: "Place", language: "Language",
            abstractNote: "Abstract", extra: "Extra"
        },
        readOnly: "Read-only preview. ",
        updatePrefix: "Update existing item · ",
        unmatchedPrefix: "Unmatched type · ",
        updateBtn: "Update Item",
        createBtn: "Create Item",
        closeBtn: "Close",
        cancelBtn: "Cancel",
        stopBatchBtn: "Stop Batch",
        prevBtn: "Previous",
        skipBtn: "Next",
        position: (pos, total) => `Item ${pos} of ${total}`,
        itemTypeLabel: "Item Type",
        creatorPlaceholder: "One name per line",
        creatorHelp: "One per line. Western names accept \"Last, First\" or \"First Last\".",
        datePlaceholder: "Not detected (e.g. 2025-10-26 or 2025)",
        fieldPlaceholder: "Not detected, enter manually",
        originalPrefix: "Original: ",
        restoreBtn: "Restore",
        existingEvidence: "Existing item · ",
        evidenceSummary: "View Field Evidence",
        pagesSummary: "View Extracted Source Text",
        cachePage: i => `Index Fragment ${i}`,
        pdfPage: i => `PDF Page ${i}`,
        emptyPage: "(No extractable text on this page)"
    }
};

window.addEventListener("DOMContentLoaded", () => {
    const review = window.arguments[0];
    const byID = id => document.getElementById(id);
    const isEn = /^en(?:$|[-_])/i.test(String(review.locale || ""));
    const t = isEn ? I18N.en : I18N.zh;
    if (typeof document !== "undefined" && "title" in document) document.title = t.windowTitle;
    if (byID("evidence-summary")) byID("evidence-summary").textContent = t.evidenceSummary;
    if (byID("pages-summary")) byID("pages-summary").textContent = t.pagesSummary;

    const { editable } = review;
    const { itemType: recognizedType, fields, evidence, warnings } = review.result;
    const typeNames = t.typeNames;
    const itemTypes = review.itemTypes || (recognizedType ? { [recognizedType]: review.labels || {} } : {});
    let currentType = review.itemType || recognizedType || Object.keys(itemTypes)[0] || "journalArticle";
    const mode = review.mode || (editable ? "create" : "preview");
    const existingFields = mode === "update" ? (review.existing?.fields || {}) : {};
    const draft = {};
    for (const [key, value] of Object.entries(existingFields)) {
        if (typeof value === "string" && value.trim()) draft[key] = value.trim();
    }
    for (const [key, value] of Object.entries(fields || {})) {
        if (typeof value === "string" && value.trim()) {
            if (key === "extra" && mode === "update" && existingFields.extra) {
                draft[key] = mergeExtraLines(existingFields.extra, value);
            } else {
                draft[key] = value.trim();
            }
        }
    }
    const formatCreators = list => (list || []).map(creator =>
        creator.name || [creator.lastName, creator.firstName].filter(Boolean).join(", ")
    ).filter(Boolean).join("\n");
    const existingCreatorsText = mode === "update" ? formatCreators(review.existing?.creators) : "";
    let creatorsText = formatCreators(review.creators);
    if (!creatorsText && mode === "update") creatorsText = existingCreatorsText;

    byID("filename").textContent = review.filename;
    const kind = typeNames[recognizedType];
    const modePrefix = !editable ? t.readOnly : mode === "update" ? t.updatePrefix : "";
    const kindPrefix = kind ? kind + " · " : recognizedType === null && editable ? t.unmatchedPrefix : "";
    byID("source").textContent = kindPrefix + modePrefix + review.input.notice;
    byID("save").hidden = !editable;
    if (editable) byID("save").textContent = mode === "update" ? t.updateBtn : t.createBtn;
    if (!editable) byID("stop").textContent = t.closeBtn;
    else if (isEn) byID("stop").textContent = t.cancelBtn;
    byID("position").textContent = review.total > 1 ? t.position(review.position, review.total) : "";
    if (review.total > 1) {
        byID("skip").hidden = false;
        byID("skip").textContent = t.skipBtn;
        byID("stop").textContent = t.stopBatchBtn;
        const prevBtn = byID("prev");
        if (prevBtn) {
            prevBtn.hidden = review.position <= 1;
            prevBtn.textContent = t.prevBtn;
        }
    }
    if (warnings.length) {
        byID("warnings").textContent = warnings.join("\n");
        byID("warnings").hidden = false;
    }

    const coreKeys = {
        journalArticle: new Set(["title", "authors", "publicationTitle", "date"]),
        conferencePaper: new Set(["title", "authors", "proceedingsTitle", "date"]),
        preprint: new Set(["title", "authors", "repository", "date"]),
        thesis: new Set(["title", "authors", "university", "thesisType", "date"]),
        patent: new Set(["title", "inventors", "patentNumber", "filingDate"]),
        report: new Set(["title", "authors", "institution", "date"])
    };
    const dateKeys = new Set(["date", "filingDate", "issueDate"]);

    function saveVisibleDraft() {
        const creatorKey = currentType === "patent" ? "inventors" : "authors";
        const labels = itemTypes[currentType] || {};
        for (const key of Object.keys(labels)) {
            const control = byID(key);
            if (!control) continue;
            if (key === creatorKey) creatorsText = control.value;
            else draft[key] = control.value;
        }
    }

    function renderFields() {
        const form = byID("fields");
        const evidenceList = byID("evidence");
        form.replaceChildren();
        evidenceList.replaceChildren();

        const labels = itemTypes[currentType] || {};
        const creatorKey = currentType === "patent" ? "inventors" : "authors";

        if (Object.keys(itemTypes).length) {
            const typeLabel = document.createElement("label");
            typeLabel.htmlFor = "itemType";
            typeLabel.textContent = t.itemTypeLabel;
            const select = document.createElement("select");
            select.id = "itemType";
            select.disabled = !editable;
            for (const typeKey of Object.keys(itemTypes)) {
                const option = document.createElement("option");
                option.value = typeKey;
                option.textContent = typeNames[typeKey] || typeKey;
                select.append(option);
            }
            select.value = currentType;
            select.addEventListener("change", () => {
                saveVisibleDraft();
                currentType = select.value;
                renderFields();
            });
            const wrapper = document.createElement("div");
            wrapper.append(select);
            form.append(typeLabel, wrapper);
        }

        for (const [key, rawLabel] of Object.entries(labels)) {
            const label = (isEn && t.fieldLabels?.[key]) || rawLabel;
            const caption = document.createElement("label");
            caption.htmlFor = key;
            caption.textContent = label;
            const multiline = ["title", creatorKey, "extra", "abstractNote"].includes(key);
            const control = document.createElement(multiline ? "textarea" : "input");
            control.id = key;
            control.readOnly = !editable;
            control.required = key === "title";
            if (multiline) control.rows = key === "abstractNote" ? 3 : 2;
            const wrapper = document.createElement("div");
            wrapper.append(control);
            form.append(caption, wrapper);

            if (key === creatorKey) {
                control.value = creatorsText;
                if (editable) {
                    control.placeholder = t.creatorPlaceholder;
                    const hint = document.createElement("small");
                    hint.id = "names-help";
                    hint.textContent = t.creatorHelp;
                    control.setAttribute("aria-describedby", hint.id);
                    wrapper.append(hint);
                }
            }
            else {
                control.value = draft[key] || "";
                if (editable) {
                    control.placeholder = dateKeys.has(key) ? t.datePlaceholder : t.fieldPlaceholder;
                }
            }

            const existingVal = mode === "update"
                ? (key === creatorKey ? existingCreatorsText : (existingFields[key] || ""))
                : "";
            let diffNote = null;
            if (editable && mode === "update" && existingVal) {
                diffNote = document.createElement("small");
                diffNote.className = "diff-note";
                const diffText = document.createElement("span");
                const preview = existingVal.replace(/\s+/g, " ");
                diffText.textContent = t.originalPrefix + (preview.length > 80 ? preview.slice(0, 80) + "…" : preview);
                const restoreBtn = document.createElement("button");
                restoreBtn.type = "button";
                restoreBtn.className = "restore-btn";
                restoreBtn.textContent = t.restoreBtn;
                restoreBtn.addEventListener("click", () => {
                    control.value = existingVal;
                    if (key === creatorKey) creatorsText = existingVal;
                    else draft[key] = existingVal;
                    updateFieldState();
                });
                diffNote.append(diffText, restoreBtn);
                wrapper.append(diffNote);
            }

            const updateFieldState = () => {
                const missing = editable && !!coreKeys[currentType]?.has(key) && !control.value.trim();
                control.classList.toggle("missing", missing);
                const changed = editable && mode === "update" && !!existingVal && control.value.trim() !== existingVal.trim();
                control.classList.toggle("changed", changed);
                if (diffNote) diffNote.hidden = !changed;
            };
            updateFieldState();
            control.addEventListener("input", () => {
                if (key === creatorKey) creatorsText = control.value;
                else draft[key] = control.value;
                updateFieldState();
            });

            const quoteText = evidence[key] || (mode === "update" && existingFields[key] && key !== creatorKey
                ? t.existingEvidence + existingFields[key]
                : "");
            if (quoteText) {
                const term = document.createElement("dt");
                term.textContent = label;
                const quote = document.createElement("dd");
                quote.textContent = quoteText;
                evidenceList.append(term, quote);
            }
        }
        byID("evidence-section").hidden = !evidenceList.childElementCount;
    }

    renderFields();

    review.input.pages.forEach((page, index) => {
        const heading = document.createElement("h2");
        heading.textContent = review.input.source === "cache" ? t.cachePage(index + 1) : t.pdfPage(index + 1);
        const text = document.createElement("pre");
        text.textContent = page || t.emptyPage;
        byID("pages").append(heading, text);
    });
    byID("fields").addEventListener("submit", event => {
        event.preventDefault();
        if (!editable) return;
        saveVisibleDraft();
        if (!byID("title")?.value.trim()) {
            byID("title")?.focus();
            return;
        }
        const labels = itemTypes[currentType] || {};
        const creatorKey = currentType === "patent" ? "inventors" : "authors";
        review.itemType = currentType;
        review.fields = Object.fromEntries(Object.keys(labels).filter(key => key !== creatorKey)
            .map(key => [key, (draft[key] || "").trim()]));
        const creatorType = currentType === "patent" ? "inventor" : "author";
        review.fields.creators = creatorsText.split(/\r?\n/u)
            .map(name => name.trim()).filter(Boolean)
            .map(name => parseCreatorInput(name, creatorType));
        review.action = "save";
        window.close();
    });
    const prevBtn = byID("prev");
    if (prevBtn) {
        prevBtn.addEventListener("click", () => {
            review.action = "prev";
            window.close();
        });
    }
    byID("skip").addEventListener("click", () => {
        review.action = "skip";
        window.close();
    });
    byID("stop").addEventListener("click", () => window.close());
    document.addEventListener("keydown", event => {
        if (event.key === "Escape") window.close();
        else if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && editable) {
            event.preventDefault();
            const form = byID("fields");
            if (typeof form?.requestSubmit === "function") form.requestSubmit();
            else if (typeof form?.dispatch === "function") form.dispatch("submit");
        }
    });
});

# MetaFolio for Zotero

[简体中文](README.md)

When Zotero can’t find a match for a PDF, MetaFolio can read its opening pages and help you create or update a library item. It works offline with journal articles (Wiley, Elsevier, IOP, Springer, APS, MDPI, Frontiers, Optica, Nature/BMC, Oxford, IEEE, and more), arXiv / bioRxiv / medRxiv preprints, theses and dissertations, and Chinese and English patents. Even when no publisher template matches, it prefills available DOI, year, and PDF title metadata with a low-confidence notice. You can check each field against the extracted text and make corrections before saving. Everything runs locally on your computer.

## Install

MetaFolio supports Zotero 7–11. Download the `.xpi` file under **Assets** on the [latest release](https://github.com/Aquascend/zotero-metafolio/releases/latest). In Zotero, open **Tools → Plugins**, click the gear icon, choose **Install Plugin From File…**, and select the downloaded file.

If you have version 1.2.0 or earlier, install the new XPI once using the steps above. Starting with 1.3.0, Zotero can check for and install future updates automatically.

## Use

Right-click a PDF (or an item with a PDF attachment) in your library and choose **Extract PDF Metadata with MetaFolio…** (the UI automatically follows Zotero’s Chinese or English locale). Expand **View Field Evidence** to see the text behind each field, or widen the window for a side-by-side layout with the extracted text.

Review or fill in any missing fields and click **Create Item** or **Update Item** (or press `Ctrl+Enter` / `Cmd+Enter`). You can switch among 6 item types (Journal Article, Conference Paper, Preprint, Thesis, Patent, Report), navigate back and forth across batch items, and restore individual original values when updating an existing parent item in place. Read-only libraries open in read-only preview mode. Image-only scans need OCR first.

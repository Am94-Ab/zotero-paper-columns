# Paper Columns for Zotero

Paper Columns turns the Zotero item list into a working table for a literature review. It adds coloured columns for reading status, topic, research question, paper type, screening decision and quality score, then uses those values to draw charts, build a research question matrix and export everything to Excel, CSV or Word.

It grew out of the everyday work on a systematic literature review.

![Item list with the Paper type, Reading and Aspect columns](images/item-list.png)

## What it does

- Filters on every column header, as in Excel: Title, Creator, Year and the other Zotero columns, the columns of this plugin, and those of other plugins.
- Thirteen ready-made columns that you set by clicking a cell. You can rename, recolour, reorder, add or remove any of them.
- A separate set of topics and research questions for each research project, in the same library.
- Checking a citation in Word: the window for editing a citation shows which highlight of the source your sentence is based on, and whether a quotation matches the original word for word.
- A dashboard with charts, an evidence map and a list of missing information.
- A matrix that links each paper to the research questions it answers.
- Export to Excel, CSV or Word, with your highlights and comments if you want them.
- A backup of your papers and PDFs in the same folders as in Zotero, or of the whole library, to any folder, including a Google Drive folder.
- Google translation of the text you select in the PDF reader, and of titles and abstracts.

## Installation

You need Zotero 10 or 11. The plugin has been tested on Zotero 10.0.11 for Windows; other systems should work but have not been tried.

1. Download the `.xpi` file from the [latest release](https://github.com/Am94-Ab/zotero-paper-columns/releases/latest). In Firefox, right-click the link and choose **Save Link As**, otherwise Firefox tries to install the file itself.
2. In Zotero, open **Tools → Plugins**.
3. Click the gear icon, choose **Install Plugin From File…** and pick the downloaded file.
4. Right-click the header of the item list to choose which columns you see.

From version 1.4.2 on, Zotero looks for a new version once a day and installs it by itself. To check at once, or to switch this off, open **Tools → Plugins** and use the gear icon. If you have an older version, install the newer file once by hand. Your values and settings stay in both cases.

## First steps

The default topics come from a review about technical debt, and translation is set to Arabic. Change both before you start:

- **Your topics and questions:** click the Paper Columns button in the toolbar, then **Research → New research…**. Type a name, one topic per line and one research question per line. RQ1, RQ2 and so on are added for you.
- **Your language:** open **Column settings…** from the same button and choose the language to translate into. You can also turn translation off there. The box for fixed terms holds one Arabic example that you can delete.

> [!IMPORTANT]
> Translation is on by default. Text you select in the PDF reader is sent to Google as soon as you select it, until you change this to "when I press Translate" or "never" in the settings.

## Usage

### Setting values

Click a cell and choose a value. To set many papers at once, select them, right-click and open **Paper Columns**. The menu also has **New value…** and **Edit "Aspect"…** (or the name of the column you clicked). If you rename a value, the plugin asks whether the papers that already have it should follow.

| Column | Default values |
|---|---|
| Reading | to read, reading, read, read again |
| Priority | high, medium, low |
| Aspect | the topics of your research; a paper can have several |
| Research questions | RQ1, RQ2…; a paper can have several |
| Paper type | original article, review, short paper, position paper, guideline, book or chapter, report, thesis, website |
| Contribution | framework, tool, model, dataset, algorithm, empirical study |
| Method | experiment, repository mining, case study, survey, interviews, benchmark, new approach, literature review |
| Decision | include, uncertain, exclude |
| Exclusion reason | off topic, no empirical results, not peer-reviewed, not in English, no full text, duplicate or other version |
| Quality | 4/4 to 0/4 |
| Key finding, Gap, Title translation | free text |

### Filtering the list

Click the funnel on a column header, or right-click the header and choose **Filter…**. Tick the values you want and press **OK**.

![Filter window of the Aspect column](images/column-filter.png)

- **Values:** each value shows its number of papers. Typing in the search box ticks the results of the search. Papers without a value are under **(Blanks)**.
- **Several columns:** a paper must pass the filters of all columns. Within one column, one ticked value is enough. For columns that can hold several values, such as Aspect, Research questions and Tags, you can also ask for all ticked values or for none of them.
- **Text columns** also have **Contains** and **Does not contain**. For Creator this looks at all authors, not only the first. Capitals and accents make no difference.
- **Year and dates** also have **From** and **To**. Write `2020`, `2020-05` or `2020-05-31`.
- **Attachments and notes:** these headers are too narrow for a funnel, so right-click them. The Attachments filter finds papers with or without a PDF.
- **Tags:** Zotero has no column for tags. Open the toolbar button and choose **Other columns → Tags…**.

Filtered headers and the toolbar button turn blue. The filters stay on when you open another collection and end when you close Zotero. **Clear all filters** is in the toolbar menu, and the menu of a header has it too. Exports and the dashboard use the filtered list.

A filter only hides papers from the list and never changes them. If Zotero has to show a paper that is hidden, for example after **Show in Library**, the filters that hide it are switched off.

The toolbar button also filters by one value of a column with a single click, for example only papers marked *To read*.

### Checking a citation in Word

Put the cursor on a citation in Word and click **Add/Edit Citation**, as usual. Below the citation, the window shows your sentence and, for each cited source, the highlight that the sentence is most likely based on. This helps when you cite the same paper in several places and no longer know which passage each sentence comes from.

![Citation window with the sentence and the closest highlight](images/citation-highlights.png)

- **Your sentence:** in Word for Windows, the plugin reads the sentence around the citation. It only reads it: nothing in the document changes and nothing is sent anywhere. In other word processors, or if the sentence is not found, paste or type it into the box.
- **Closest to your sentence:** the highlight whose text or comment shares the most words and numbers with your sentence, so an Arabic or other comment counts too. It is a suggestion, so read it before you rely on it. The other highlights are behind **Show other highlights**.
- **Link:** once you have checked a highlight, click **Link**. The window remembers it for this citation and shows it first next time, even after you reword the sentence. A highlight that is linked to another citation says so.
- **Quotations:** text in quotation marks is looked up word for word in the highlights and in the text of the PDF. A quotation that differs from the source is reported.
- **Cites other works:** a highlight that itself cites other papers, for example with "[4, 21]", is marked as a reminder to cite the original work.
- **Cite page** adds the page of the highlight to the citation. Click the page, for example **p. 7**, to open the PDF at that highlight.
- **Show in Zotero** selects the source in your library, and **Open PDF** opens its file. A source that is stored only in the document is marked as not linked to your library.

Links are kept in Zotero's settings, not in the document or in your items. Press Esc to close the window without changing the citation. Click **Cited sources** to fold the whole panel.

### Research dashboard

Open **Research dashboard…** from the toolbar button. It covers either the papers in the current list or the whole library, so you can open a collection first and look at that collection only. Click a bar or a bubble to see its papers. Every chart can be saved as PNG (300 dpi), SVG or an Excel table.

![Dashboard overview](images/dashboard-overview.png)

**Trends** shows how the papers spread over the years, split by any column.

![Papers per year, split by aspect](images/trends.png)

**Evidence map** crosses two columns. Dashed circles are combinations without a paper. Some are real research gaps, others only reflect the limits of your search, so check them before you write about them.

![Evidence map of aspect by year](images/evidence-map.png)

Two more pages list the most common venues, authors and title phrases (**Sources**), and the papers that lack a DOI, an abstract, a PDF or another detail (**Missing information**).

### Research question matrix

Open **Research question matrix…** and click a cell to link a paper to a question, or click again to undo it. The bottom row counts the papers per question. The matrix can be exported too.

![Research question matrix](images/research-question-matrix.png)

### Export

Open **Export to Excel, CSV or Word…**. Choose the papers, the columns and, if you like, the annotations by tag. Excel files keep the colours and can include a sheet with the number of papers per value.

![Export window](images/export.png)

### Backup

**Back up the library…** offers two kinds of backup:

- **Papers and their files** copies every PDF and other attachment into folders that match your collections and subcollections. A paper in two collections appears in both folders, and papers in no collection go to `Unfiled`. If you wish, your highlights and comments are written into the copied PDFs; the originals are not changed. The backup also has `Papers.xlsx`, a list of all papers and annotations, and `Papers.rdf`, which Zotero can import with its collections, notes and tags.
- **Everything, to restore Zotero itself** saves the database, stored PDFs, linked files and the other files in the Zotero folder, with a short text file that explains how to restore them.

Both can be saved as a folder or as one ZIP file. If Google Drive for desktop is installed, a button selects its folder and Drive uploads the backup afterwards. For a very large library, choose the folder format. Files that Zotero could not find are listed in the text file of the backup.

The second kind does not include Zotero's own preferences. That means your column setup and list of researches are not in it, although the values of the papers are.

### Translation

Select text in the PDF reader and the translation appears in the popup. From there you can copy it, save it as a highlight with the translation in the comment, join it with text that continues in the next column or page, or open the text on the Google Translate website. To translate titles or an abstract, right-click the paper in the list.

There are two qualities:

- **Standard** is free and needs no key. Google limits the number of requests.
- **Advanced** uses Google Gemini with your own key from [Google AI Studio](https://aistudio.google.com/apikey). Zotero keeps the key in its password store.

If Translate for Zotero is also installed, Paper Columns waits until you press its **Translate** button.

## Where your data is kept

Values are ordinary Zotero tags such as `reading : read` or `rq : RQ1`, and the free-text columns are lines in the *Extra* field. They sync with Zotero and remain if you remove the plugin. Don't delete these tags: the columns read from them. The plugin hides them from the tag list at the bottom left to keep it short, and a setting shows them again.

The plugin has no server and collects nothing. It contacts the internet for one thing only, translation, and then sends the selected text, title or abstract to Google. Apart from that, Zotero itself asks GitHub once a day whether there is a new version. With a free Gemini key, Google may use that text and people may read it, so don't send unpublished or confidential work.

## Building from source

An `.xpi` file is a ZIP archive with `manifest.json` at its top level. There are no dependencies and no build step:

```bash
cd src
zip -r ../paper-columns.xpi .
```

## Known issues

- Advanced translation has been tested with simulated answers and with Google's real error replies, but not yet with a working key.

Found something else? Please [open an issue](https://github.com/Am94-Ab/zotero-paper-columns/issues) with your Zotero version and what you clicked.

## License

[MIT](LICENSE). You may use, change and share the plugin, also in your own projects, as long as you keep the copyright notice.

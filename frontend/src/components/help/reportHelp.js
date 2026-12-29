// Help for TS1 test reports: shown by the "?" button on the job card and Reports pages, and by
// "How it works" in the report builder. Same shape as helpContent.js (title, summary, sections).
//
// This is also the user manual: `node frontend/scripts/reportManual.js` makes the Word file
// (public/manuals/TS1_Report_User_Manual.docx, downloaded from "How it works") from REPORT_HELP,
// so the two always say the same. Run it again after changing the text below.
// In a point, the words before " - " are printed in bold in the Word manual.

export const REPORT_MANUAL_URL = `${process.env.PUBLIC_URL || ""}/manuals/TS1_Report_User_Manual.docx`;

export const REPORT_HELP = {
  title: "TS1 test reports",
  manualUrl: REPORT_MANUAL_URL, // "Download the user manual" above the sections
  summary:
    "A test report is made in Lab Bee from the job card, checked by the Quality team, sent to the customer as a draft, and issued as a signed final PDF with a customer link and QR code. A report made outside Lab Bee can be brought in and issued too. Every Word version is kept on the server.",
  sections: [
    {
      heading: "1. Who does what",
      points: [
        "Test engineers - fill in the job card: EUTs with their serial numbers, the test rows, and each test's end date. A test with an end date is listed as a report To prepare.",
        "Reports team (Reports & Scrutiny) - prepare the report in the report builder (or in Word), send it for review, send the draft to the customer, record the customer's answer, and make and issue the final.",
        "Quality team and Lab Manager (reviewers) - review the draft: approve it or return it with comments. They also withdraw an issued final, and look after Reports > Settings (checks, signatories, images, teams).",
        "Accounts - mark the job card OK for the final report once payment / PO is checked. No final is issued before that.",
        "Administration - may do any step at any stage (kept in the history as an override) and may delete a report that has not been issued yet.",
        "Lab Bee tells the next person by a notification at each step: the reports team when a test ends, the reviewers when a report is sent for review, the sender when it comes back.",
      ],
    },
    {
      heading: "2. Before you start",
      points: [
        "The job card is saved and the test row has its end date. Only then does the report show as To prepare on the job card and on the Reports page.",
        "Test Category and Test Discipline on the job card - both are printed in Table 01, row 8 Test Discipline/Group, as e.g. Electrical / Environmental. Fill both in.",
        "EUT serial numbers - the EUT serial no. of the test row decides which EUTs go into Table 02. Write them as a list (001, 002) or a range (082 to 088). For batches, put each batch's own serial numbers in its test row: Table 02 then has one row per batch, also when the job card lists all the samples in one EUT row. When none match (e.g. As attached), all the job card's EUTs are used and the builder says so, and it names serial numbers that are not in the job card.",
        "A test done only for R&D can be marked No report (R&D) on the job card: no report is then expected for it.",
        "A test row with the instruction Hold Report shows a Hold report chip: prepare it only when told.",
      ],
    },
    {
      heading: "3. What a Lab Bee report contains",
      points: [
        "Page 1 - test report title, customer, report and ULR numbers, draft / issue dates and the signatures (Prepared / Reviewed / Authorized).",
        "Table 01 General Information - sample received date, test start and end dates, service request (JC) number, requester, company, test location, lab conditions, project, sample condition, standard, and Test Discipline/Group.",
        "Chambers used, Table 02 EUT details, Table 03 tests conducted, the notes under it and your own tables (Table 04, 05 ...).",
        "Appendix A - the photos.",
        "Graphs and test documents - with the TEST DESCRIPTION and UNITS UNDER TEST tables before them where the test needs them.",
        "Annexures - the attachments (Annexure-1, 2 ...), e.g. the list of sample serial numbers.",
        "End of the report and the disclaimer. Every page has the report header (number, ULR, DRAFT on drafts) and the document control footer.",
      ],
    },
    {
      heading: "4. Start a report (job card)",
      points: [
        "One test row - press Report on the row once the test has ended.",
        "Several rows in one report (batches of a test, or the stages of an ESS test) - tick the rows, then press Make one report (Make the ESS report) above the table.",
        "Different tests in one report (e.g. Thermal Cycling, Vibration, Pre Random Vibration, Thermal Cycling, Post Random Vibration) - tick the rows in the order they must print and press Make one report. Each row is a stage of its own, in that order.",
        "Order - the tests print in the order you tick them (rows 6, 5, 4 if ticked so). The bar above the table shows the order; Change order moves them.",
        "Add a test to a report already prepared - press Add / arrange tests under Open report (or Tests in this report in the builder). Add another finished test of the job card, take one out, or move them up and down, then generate the draft again. What was typed for the other tests stays. The first test the report was made for can be moved but not taken out. A test in another report must be taken out of that report first. A report already reviewed goes back to Prepared and is reviewed again; an issued final must be amended first.",
        "A test taken out can be reported again on its own. Its photos and graphs are kept, not printed, and come back if it is added again.",
        "Open report on a row opens the report it belongs to. If the saved work covers other rows of the job card, they join the report by themselves (a message says which).",
        "The report builder opens. What you type is saved every few seconds (and with Save progress); close it and come back later, anyone can continue it.",
        "Start over (in the builder) forgets what was typed and starts again from the job card. Photos, graphs and attachments stay.",
      ],
    },
    {
      heading: "5. Builder step 1: Report Info",
      points: [
        "Report type - NABL or NON-NABL. A NABL final gets the NABL mark and the ULR number.",
        "Test code - pick from the list or type your own (e.g. TC, VIB/TC/VIB).",
        "Report number - needed for every draft. A number already used on another test gets a warning: it is usually a typing slip.",
        "ULR number - optional on a draft, needed for the final NABL report (asked for when the final is made if it is missing).",
        "Original report issue date - printed on page 1.",
        "Lab environmental conditions (Table 01) - temperature, humidity and pressure. Pressure is filled in (91.32 kPa); change it only if needed. An empty temperature or humidity prints as ____ to fill in by hand.",
        "Chambers used - filled from the test row; add, change or remove chambers and their details.",
      ],
    },
    {
      heading: "6. Builder step 2: Report Content",
      points: [
        "Report layout and title - the layout is picked from the tests (thermal, vibration, ESS, different tests in one report ...) and decides which tables and pages the report has. The title is printed as ... TEST REPORT.",
        "Table 02 EUT details - filled with the EUTs of the ticked test rows, one row per batch. Fill again from the job card, choose others from all the job card's EUTs, or add, change and remove rows. When the list of serial numbers is long, write Refer Annexure-1 and add the list as an attachment (step 4).",
        "Table 03 tests conducted - one row per test or batch. The arrows change the order; the photos, test data tables and graphs follow it. The test profile comes from the job card's test with the same name (Thermal Cycling, Burn-In ...); when none fits, pick one under the empty field. Split a test into more rows when the report lists its parts. The first column, the specification heading and lines can be changed.",
        "Notes under Table 03 - printed as typed.",
        "Your own tables (optional) - a title, column headings separated by |, and one row per line with cells separated by |. They print after Table 03 as Table 04, 05 ...",
        "Test data table before the graphs, and the note under the graph - whether the TEST DESCRIPTION and UNITS UNDER TEST tables print (once, or for each batch), and the note printed under the graphs.",
      ],
    },
    {
      heading: "7. Builder step 3: Photos (Appendix A)",
      points: [
        "Upload photos into their place - Before test, Test setup, X / Y / Z axis (vibration), During test, After test.",
        "How the photos are arranged - All together, or Sample wise (each sample, batch, ESS stage or test with its own photos). Photos not given to a sample print first; drag them to a sample.",
        "Size - half-size photos print two side by side; set a photo to full size to print it alone, full width.",
        "Label and caption - a label (e.g. the sample serial number) is printed above or below the photo, left, centre or right; type it before uploading to put it on every photo of that upload. A caption goes under the photo.",
        "Order - drag photos, or use the arrows. Pages - choose where new pages start; switch one off when it leaves a big empty space.",
        "Big phone photos are made smaller (2000 px on the long side) so the report stays a workable size. HEIC photos can't be used: set the phone camera to Most compatible (JPG).",
      ],
    },
    {
      heading: "8. Builder step 4: Logo, Graphs & Attachments",
      points: [
        "Customer logo - from the Customers page, or upload one for this report only. Switch it off to leave it out.",
        "Graphs and test documents - pictures (JPG / PNG) and Word files (.doc or .docx, e.g. from the vibration controller). Pictures go in exactly as uploaded, at full quality. Word files go into the report as they are; old .doc files are converted on the server. Each can be portrait or landscape, and printed after a sample / stage / batch or at the end. Give a heading if needed.",
        "Make from data - draws a graph from a data logger or chamber file (CSV or Excel) in the lab's style and adds it to the report (the same as the Graph Maker page).",
        "Test data tables - the TEST DESCRIPTION and UNITS UNDER TEST tables printed before the graphs (one per batch). They are filled from the job card; type over anything to change it for this report. Reset fills a table from the job card again.",
        "Attachments (annexures) - for the serial numbers of the samples or any other data the report refers to. Add pictures (JPG / PNG), Word files (.doc / .docx) or Excel / CSV files (.xlsx, .xls, .csv). Each prints on a new page at the end of the report as ANNEXURE-1, ANNEXURE-2 ... with its title (the file name if no title is given).",
        "Attachments - pictures stay as sharp as uploaded; Word files go in exactly as they are; every sheet of an Excel file that has data prints as a table, its first row as the header row (repeated on every page), values as Excel shows them; a CSV prints as written (001 stays 001). Set portrait or landscape (landscape for wide sheets), and the order with the arrows.",
        "A PDF can't be put into a report. Open the PDF in Word and save it as .docx, or save its pages as pictures, and add those.",
      ],
    },
    {
      heading: "9. Builder step 5: Review, and making the draft",
      points: [
        "Review - a summary of everything before the draft is made: numbers, chambers, tables, photos, graphs, attachments and logo.",
        "The live preview on the right shows the report as it is being typed, Word files included. For a large report press Refresh to update it. Drag the bar between the form and the preview to make it wider.",
        "Generate the draft - makes the Word report (marked DRAFT), shows it, and saves it in Lab Bee as a draft version (download it from the preview or the report's page). The report is now Prepared.",
        "To change a saved draft - open the builder again (Open report), change what is needed and press Update draft vN. The same version is replaced, no extra drafts.",
        "Tick Save as a new version to keep the current version as it is and make the next one (e.g. to keep what the reviewer saw).",
        "A new version is always made once the draft went to the customer, or when the latest version is a Word file uploaded by hand, so what the customer received and anyone's Word edits are never overwritten.",
      ],
    },
    {
      heading: "10. Editing the report in Word",
      points: [
        "Small changes can be made in Word - download the draft from the report's page, edit it, and upload it with Upload a Word version. That makes a new version. Generating again from the builder does not include edits made only in Word.",
        "Lab Bee does not lock the file. If Word shows a yellow Protected View bar, click Enable Editing (or right-click the file > Properties > Unblock).",
        "Pages start with ordinary page breaks: click at the end of the line before the gap and press Delete to join two pages.",
        "Photos sit in a borderless table, two to a row. Drag a photo, or cut and paste it, into another cell to move it. Right-click > Wrap Text > In Front of Text frees a single photo, but it then stays where it is when the text above it changes.",
        "The DRAFT mark is a Word watermark; the final is made without it. Keep the small white marker words in the draft: Lab Bee uses them to put in the signatures and the issue date.",
      ],
    },
    {
      heading: "11. Review by the Quality team",
      points: [
        "Prepared - check the latest version and press Send for review (Quality team / Lab Manager are told). Report checks set up in Settings are listed on the report: go through them before approving.",
        "Reviewers - Approve, or Return with comments (say what must change).",
        "Returned by reviewer - correct the report (update the draft, or upload a corrected Word version) and send it for review again.",
        "Skip the review - anyone can, giving the reason (kept in the history; the reviewers are told).",
      ],
    },
    {
      heading: "12. The draft and the customer",
      points: [
        "Reviewed - send the draft to the customer from Outlook, then press Draft sent to the customer (add how it was sent if useful). The test row shows Draft Report Sent.",
        "Record the customer's answer - Customer accepted - wants the final, or Customer asked for changes (say what). After changes, correct the report: a new draft version is made.",
        "A corrected version after the customer's changes may skip the review, or be recorded straight away as Customer approved the changes - wants the final.",
      ],
    },
    {
      heading: "13. The final report",
      points: [
        "Needed first - the customer accepted the draft, Accounts marked the job card OK (on the report or the job card), and the report checks marked Needed for the final are ticked.",
        "Step 1, Accounts - check payment / PO and mark the job card OK. They can also take the OK back (kept in the history).",
        "Step 2, make the final Word - pick the Word version it is made from (normally the latest draft), the final issue date, the ULR number (NABL) and who signs as Prepared by, Reviewed by and Authorized signature (the people chosen in Settings are filled in). Lab Bee removes the DRAFT mark and puts in the issue date, signatures, names, ULR and NABL mark. Everything else stays as the team left it.",
        "Check the final Word. Anything Lab Bee could not place is listed to do by hand. An edited final Word can be uploaded with Upload an edited final Word.",
        "Step 3, the PDF - in Word: File > Save As > PDF. Upload the PDF; with Create the customer link now ticked it is issued at once. The customer link and its QR code are made for that PDF (download the QR code from the report).",
        "Send the final to the customer from Outlook with the link, then press Final sent to the customer. The test row shows Final Report Sent.",
      ],
    },
    {
      heading: "14. A report made outside Lab Bee",
      points: [
        "Word file, not issued yet - upload it on the report's page with Upload a Word version. For a test with no report in Lab Bee yet, also type its report number and type. It then goes through review, customer and final as usual. Lab Bee places the signatures only where it finds its marker words; anything else it lists to do by hand.",
        "Final already made (signed PDF) - on the report's page press Upload the final made outside. Choose the final PDF (needed) and the final Word if there is one, type the report number, type, ULR (NABL) and issue date exactly as printed, pick who signed (optional), and say how it was prepared and checked. Issue this final makes the customer link and QR code at once.",
        "Lab Bee does not change these files: the customer link opens the uploaded PDF as it is. The note, the uploader and the time are kept in the report's history, and the issue is marked Made outside Lab Bee.",
        "Still checked - Accounts' OK and the report checks Needed for the final. The review and customer steps are not asked for in Lab Bee, as they were done outside: say how in the note.",
        "Not allowed - a report number already issued for another report (usually a typing slip), a test that belongs to another report, or a report already issued (re-issue it or amend it instead).",
        "Who can - the reports team, the Quality team and the Lab Manager.",
      ],
    },
    {
      heading: "15. After the final: re-issue, withdraw, amend",
      points: [
        "Re-issue - make a new final Word (or upload a new PDF) and give the reason. The customer link and QR code stay the same and open the latest issue; earlier issues stay on record.",
        "Withdraw - a reviewer withdraws an issued final, giving the reason. Upload a new draft to start again.",
        "Amend - for a final the customer (or the lab) wants changed: Amend on the report, or Reports > Amend a report (also for reports issued before Lab Bee). The amended report has the same number with -A1, -A2 ... and the same ULR, needs no review, goes to the customer as a draft, and its final replaces the earlier issue on the same link. Page 1 keeps the original issue date and adds the table of amendments.",
      ],
    },
    {
      heading: "16. Reports page and settings (TS1 > Reports)",
      points: [
        "In progress - every report not yet issued, with its stage, who it waits for (reports team, Quality, customer or Accounts) and its due date. It opens on the current month; Show all time shows older ones. Click a report for its page: versions, history, upload and final steps.",
        "Issued - final reports, their PDFs, customer links and QR codes.",
        "Dashboard - where every open report is now: one box per step with how many reports, who has to act, and how many are overdue. Click a box to see its reports. Below it, the reports waiting longest and what was done in the last 24 hours. The period at the bottom shows how a month or a date range went: drafts and finals, how many were sent on time, and how long each step took.",
        "Settings > Report checks - what must be ticked on each report, who ticks it, and whether it is needed before the final.",
        "Settings > Signatories - names, designations and signature images printed for Prepared / Reviewed / Authorized; Shown on reports chooses who is printed in each place (Automatic = who usually signs there). A signatory can be made inactive or deleted.",
        "Settings > Report images - the lab logo in the report header, the NABL mark, stamps and other images, each with the dates it is valid.",
        "Settings > Teams & due dates - the reports team, Accounts, and the days each step should take.",
      ],
    },
    {
      heading: "17. Good to know",
      points: [
        "Batch reports - each batch gets its own photos, test data table and graphs, in the order of Table 03.",
        "Different tests in one report - each test gets its own photos and graphs, in the order of Table 03; the test data table prints before the graphs of the thermal and climatic tests. A draft saved before December 2026 keeps its old layout: choose Different tests in one report under Report layout.",
        "The preview is a close copy of Word; page breaks can differ slightly. The downloaded Word file is the real report.",
        "Graph quality - graphs are stored as uploaded and Word is told not to compress pictures, so they stay sharp in the PDF. A graph uploaded with an older Lab Bee (before December 2026) may have been made smaller: if it looks blurred, upload it again.",
        "A file the web server refuses as too large - ask the administrator to raise the upload limit (client_max_body_size in nginx).",
        "Delete a report (Admin) - only before a final is issued, to prepare it again from the start; type the report number to confirm.",
      ],
    },
  ],
};

export const GRAPH_MAKER_HELP = {
  title: "Graph Maker",
  summary:
    "Draws a test graph from a data logger or chamber file (CSV or Excel) in the style of the lab's reports, and downloads it as a picture. In the report builder, Logo, Graphs & Attachments > Make from data does the same and adds the graph to the report directly.",
  sections: [
    {
      heading: "How to use it",
      points: [
        "Open the CSV or Excel file (for an Excel file with several sheets, pick the Sheet). Check the column used Along the bottom (date / time) and, if dates are read wrongly, Dates in the file.",
        "Pick the value columns to draw (temperature, humidity ...). The scale is automatic; set Lowest / Highest / Step to fix it.",
        "Add the titles if needed: above the graph, left side (e.g. Temperature (°C)) and bottom (e.g. Date & Time).",
        "Check the graph, then download it as a picture, or in the report builder press Add to the report.",
      ],
    },
  ],
};

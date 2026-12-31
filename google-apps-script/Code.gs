/**
 * Google Apps Script — Student MCQ Result Collector
 * Author template for Roshan Barik (Odia & English Chapter MCQ Tests)
 *
 * SETUP (takes ~2 minutes):
 * 1. Open Google Sheets (https://sheets.new) and create a sheet, e.g. "Class 10 MCQ Results".
 * 2. Click Extensions -> Apps Script.
 * 3. Delete any code inside Code.gs and paste this ENTIRE file.
 * 4. Click Save (Ctrl+S).
 * 5. Click Deploy -> New deployment.
 * 6. Select Type: "Web app".
 *    - Description: MCQ Result Collector v1
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 7. Click Deploy -> Authorize access -> allow your Google account.
 * 8. Copy the Web App URL (ends with /exec) and paste it into config.js -> SHEETS_WEB_APP_URL.
 *
 * Reuse ONE Google Sheet + ONE Web App URL across ALL English & Odia chapter sites!
 * Each chapter automatically gets its own tab based on `sheetTab` in config.js.
 */

const HEADERS = [
  "Attempt ID",
  "Submitted At",
  "Subject",
  "Chapter",
  "Student Name",
  "School Name",
  "District",
  "Score",
  "Total",
  "Percentage (%)",
  "Grade",
  "Status",
  "Correct",
  "Wrong",
  "Unanswered",
  "Time Taken",
  "Duration (sec)",
  "Answers JSON"
];

/**
 * Prevent spreadsheet formula injection if a student types =, +, -, or @
 */
function safeCell(value) {
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    return "'" + str;
  }
  return str;
}

/**
 * Ensure a tab name is valid for Google Sheets (max 100 chars, no special chars)
 */
function cleanTabName(name) {
  const cleaned = String(name || "Results")
    .replace(/[:\\/?*\[\]]/g, " ")
    .trim()
    .slice(0, 90);
  return cleaned || "Results";
}

function getOrCreateSheet(tabName) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const safeName = cleanTabName(tabName);
  let sheet = ss.getSheetByName(safeName);

  if (!sheet) {
    sheet = ss.insertSheet(safeName);
  }

  if (sheet.getLastRow() === 0) {
    sheet.appendRow(HEADERS);
    const headerRange = sheet.getRange(1, 1, 1, HEADERS.length);
    headerRange.setFontWeight("bold");
    headerRange.setBackground("#0f5c4d");
    headerRange.setFontColor("#ffffff");
    sheet.setFrozenRows(1);
  }

  return sheet;
}

function doGet() {
  return ContentService
    .createTextOutput(JSON.stringify({
      status: "ok",
      message: "Roshan Barik MCQ Result Collector is live."
    }))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : "{}";
    const data = JSON.parse(raw);

    const sheet = getOrCreateSheet(data.sheetTab || data.chapter || "Results");

    // Format timestamp in IST (Asia/Kolkata)
    const now = new Date();
    const istTimestamp = Utilities.formatDate(now, "Asia/Kolkata", "dd-MMM-yyyy hh:mm:ss a");

    const row = [
      safeCell(data.attemptId),
      istTimestamp,
      safeCell(data.subject),
      safeCell(data.chapter),
      safeCell(data.name),
      safeCell(data.school),
      safeCell(data.district),
      Number(data.score) || 0,
      Number(data.total) || 0,
      Number(data.percentage) || 0,
      safeCell(data.grade),
      data.passed ? "PASS" : "RETRY",
      Number(data.correct) || 0,
      Number(data.wrong) || 0,
      Number(data.unanswered) || 0,
      safeCell(data.timeTaken),
      Number(data.durationSeconds) || 0,
      safeCell(JSON.stringify(data.answers || {}))
    ];

    sheet.appendRow(row);

    return ContentService
      .createTextOutput(JSON.stringify({ status: "saved", attemptId: data.attemptId || "" }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ status: "error", message: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  } finally {
    lock.releaseLock();
  }
}

/**
 * OPTIONAL: Daily Summary Email Trigger (recommended over 1 email per student!)
 * To enable:
 * 1. Update REPORT_EMAIL below with your Gmail address.
 * 2. Click Triggers (alarm icon on left) -> Add Trigger -> sendDailySummary -> Time-driven -> Day timer.
 */
function sendDailySummary() {
  const REPORT_EMAIL = "roshanbarik2@gmail.com";
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheets = ss.getSheets();
  const todayStr = Utilities.formatDate(new Date(), "Asia/Kolkata", "dd-MMM-yyyy");

  let lines = ["Daily MCQ Test Summary — " + todayStr, ""];
  let totalToday = 0;

  sheets.forEach(function (sheet) {
    const values = sheet.getDataRange().getValues();
    if (values.length <= 1) return;
    let count = 0;
    for (let i = 1; i < values.length; i++) {
      if (String(values[i][1]).indexOf(todayStr) === 0) {
        count++;
      }
    }
    if (count > 0) {
      totalToday += count;
      lines.push("• " + sheet.getName() + ": " + count + " submission(s)");
    }
  });

  if (totalToday === 0) return; // Don't spam on quiet days

  lines.push("");
  lines.push("Total today: " + totalToday);
  lines.push("Open Sheet: " + ss.getUrl());

  MailApp.sendEmail({
    to: REPORT_EMAIL,
    subject: "MCQ Test Report (" + totalToday + " submissions) — " + todayStr,
    body: lines.join("\n")
  });
}

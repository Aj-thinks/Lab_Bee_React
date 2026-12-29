import {
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import {
  TableContainer,
  Paper,
  Table,
  TableHead,
  TableBody,
  TableCell,
  TableRow,
  Typography,
  Dialog,
  DialogTitle,
  IconButton,
  Button,
  Grid,
  Box,
  Tooltip,
  Checkbox,
  FormControlLabel,
  CircularProgress,
  Chip,
  Stack,
  Avatar,
  DialogContent,
  DialogActions,
  TextField,
  Alert,
} from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import AssignmentIcon from "@mui/icons-material/Assignment";
import VisibilityIcon from "@mui/icons-material/Visibility";
import DownloadIcon from "@mui/icons-material/Download";
import AttachFileIcon from "@mui/icons-material/AttachFile";
import BusinessIcon from "@mui/icons-material/Business";
import DescriptionIcon from "@mui/icons-material/Description";
import ScienceIcon from "@mui/icons-material/Science";
import NotesIcon from "@mui/icons-material/Notes";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import Inventory2Icon from "@mui/icons-material/Inventory2";
import FactCheckIcon from "@mui/icons-material/FactCheck";
import PlaylistAddCheckIcon from "@mui/icons-material/PlaylistAddCheck";
import PlaylistAddIcon from "@mui/icons-material/PlaylistAdd";
import EditIcon from "@mui/icons-material/Edit";
import HistoryIcon from "@mui/icons-material/History";
import PersonIcon from "@mui/icons-material/Person";
import EventIcon from "@mui/icons-material/Event";
import dayjs from "dayjs";
import axios from "axios";

import Slide from "@mui/material/Slide";
import { serverBaseAddress } from "../Pages/APIPage";
import { UserContext } from "../Pages/UserContext";
// import { useNavigate } from "react-router-dom";
import JobCardComponent from "./JobCardComponent";
import DocumentPreviewModal from "../components/DocumentPreviewModal";
import AuditHistoryDialog from "../components/AuditHistoryDialog";
import ReportConfigDialogV2 from "../components/ReportConfig/ReportConfigDialogV2";
import ReportTestsDialog from "../components/ReportConfig/ReportTestsDialog";
import { GenerateReportDocument } from "../Reports/MainReportDocument";
import { prepareReportData } from "./TS1ReportDocument";
import { toast } from "react-toastify";
import JCChecklistPanel from "./ReportWorkflow/JCChecklistPanel";
import ReportStageButton from "./ReportWorkflow/ReportStageButton";
import FinalReleaseBox from "./ReportWorkflow/FinalReleaseBox";
import { listPhotos, loadReportPhotos, updatePhoto } from "./ReportWorkflow/reportPhotos";
import { batchGroup, batchOfGroup, photosInReport } from "../Reports/reportLayouts";
import {
  errorText,
  loadJcWorkflow,
  loadReportAssets,
  reportForRow,
  uploadReportFile,
} from "./ReportWorkflow/reportWorkflow";
import { canEditClosedJobcard } from "./jcPermissions";
import { hasAccess } from "../Pages/menuCatalog";

const Transition = forwardRef(function Transition(props, ref) {
  return <Slide direction="up" ref={ref} {...props} />;
});

// Function to format datetime
const formatDateTime = (dateString) => {
  const dateValue = dayjs(dateString);
  if (!dateValue.isValid()) {
    return "";
  }

  return dateValue.format("DD/MM/YYYY HH:mm");
};

// Look of the preview window
const BRAND = "#003366";
const STATUS_COLOR = { Open: "warning", Running: "info", "Test Completed": "secondary", Closed: "success", Close: "success" };
// The job card details in groups (labels as JCHome gives them)
const DETAIL_GROUPS = [
  { title: "Customer", icon: <BusinessIcon fontSize="small" />, labels: ["Company Name", "Company Address", "Customer Name", "Customer Email", "Contact Number", "Project Name"] },
  {
    title: "Job card",
    icon: <DescriptionIcon fontSize="small" />,
    labels: ["SRF Number", "SRF Date", "PO Number", "DC Number", "JC Open Date", "Item Received Date", "JC Created By", "JC Status", "JC Close Date"],
  },
  {
    title: "Testing",
    icon: <ScienceIcon fontSize="small" />,
    labels: ["Test Category", "Test Discipline", "Sample Condition", "Type of Request", "Report Type", "Test Witnessed By", "Test Instructions"],
  },
];
const sectionSx = { p: { xs: 1.5, sm: 2 }, mt: 2, borderRadius: 2, border: "1px solid", borderColor: "divider", boxShadow: "0 1px 3px rgba(0,0,0,0.06)", overflowX: "auto" };
const sectionTitleSx = { fontWeight: 700, color: BRAND, fontSize: "1.05rem", mb: 1.5, display: "flex", alignItems: "center", gap: 1 };
const tableSx = {
  minWidth: "100%",
  "& tbody tr:nth-of-type(even)": { bgcolor: "rgba(0, 51, 102, 0.03)" },
  "& tbody tr:hover": { bgcolor: "rgba(0, 102, 153, 0.07)" },
  "& td": { borderColor: "rgba(0,0,0,0.06)" },
};
const isBlank = (v) => v === null || v === undefined || (typeof v === "string" && (!v.trim() || v.trim() === "undefined" || v.trim() === "null"));
const nasChip = (v) =>
  v ? <Chip size="small" variant="outlined" color={v === "Yes" ? "success" : v === "No" ? "error" : "default"} label={v} sx={{ height: 22 }} /> : "–";

function DetailCard({ title, icon, items, wide = false }) {
  if (!items.length) return null;
  return (
    <Grid item xs={12} md={wide ? 12 : 4}>
      <Paper sx={{ ...sectionSx, mt: 0, height: "100%" }}>
        <Typography sx={sectionTitleSx}>
          <Avatar sx={{ width: 28, height: 28, bgcolor: "rgba(0,51,102,0.08)", color: BRAND }}>{icon}</Avatar>
          {title}
        </Typography>
        <Stack spacing={1.25}>
          {items.map((d, i) => (
            <Box key={i}>
              <Typography variant="caption" color="text.secondary" sx={{ textTransform: "uppercase", letterSpacing: 0.4, fontWeight: 600 }}>
                {d.label}
              </Typography>
              <Typography component="div" variant="body2" sx={{ fontWeight: 500, wordBreak: "break-word", whiteSpace: "pre-wrap" }}>
                {isBlank(d.value) ? <span style={{ color: "#9e9e9e" }}>–</span> : d.value}
              </Typography>
            </Box>
          ))}
        </Stack>
      </Paper>
    </Grid>
  );
}

export default function JCPreview({
  open,
  onClose,
  jcCategory,
  jcNumber,
  jcStatus,
  primaryJCDetails,
  eutRows,
  testRows,
  testDetailsRows,
  attachedFiles = [],
  onEdit,
  editJc,
  jcId,
  jobcard = null, // the saved bea_jobcards row (report data is taken from it)
  openReportFor = null, // from the Reports board: the test row whose report window opens at once
  onReportOpened,
}) {
  const { loggedInUserDepartment, loggedInUserRole, access } =
    useContext(UserContext);

  // State for attached-document preview
  const [attachmentPreviewOpen, setAttachmentPreviewOpen] = useState(false);
  const [attachmentBlob, setAttachmentBlob] = useState(null);
  const [attachmentName, setAttachmentName] = useState("");
  const [attachmentType, setAttachmentType] = useState("");
  const [attachmentLoading, setAttachmentLoading] = useState(false);

  // State for document preview modal
  const [previewModalOpen, setPreviewModalOpen] = useState(false);
  const [previewDocumentBlob, setPreviewDocumentBlob] = useState(null);
  const [previewFileName, setPreviewFileName] = useState("");

  // State for report config dialog
  const [configDialogOpen, setConfigDialogOpen] = useState(false);
  const [pendingReportData, setPendingReportData] = useState(null);
  const [lastReportConfig, setLastReportConfig] = useState(null); // Store last config for Previous button
  const [reportPrefill, setReportPrefill] = useState(null); // what the report dialog fills in itself

  // State for audit history dialog
  const [auditHistoryOpen, setAuditHistoryOpen] = useState(false);

  //State for ESS Tests selection and to generate ESS test report.
  const [selectedESSTests, setSelectedESSTests] = useState([]);

  // Report workflow and checklist of this job card (stages, reviews, final issues)
  const [workflow, setWorkflow] = useState(null);
  const [workflowError, setWorkflowError] = useState("");
  const refreshWorkflow = useCallback(() => {
    if (!open || !jcNumber || (jcCategory && jcCategory !== "TS1")) return;
    loadJcWorkflow(jcNumber)
      .then((w) => {
        setWorkflow(w);
        setWorkflowError("");
      })
      .catch((err) => {
        setWorkflow(null);
        // shown to Accounts / Administration: without it the report status and Accounts' OK
        // box are missing with no reason given
        setWorkflowError(errorText(err, "The report status of this job card could not be loaded"));
      });
  }, [open, jcNumber, jcCategory]);
  useEffect(() => {
    refreshWorkflow();
  }, [refreshWorkflow]);

  // Tests done only for R&D: "No report" with an optional reason (saved at once)
  const [noReportFor, setNoReportFor] = useState(null); // the row being marked
  const [noReportReason, setNoReportReason] = useState("");
  const [noReportLocal, setNoReportLocal] = useState({}); // changes made in this window
  const noReportOf = (row) => {
    if (noReportLocal[row.id]) return noReportLocal[row.id];
    const saved = (workflow?.noReports || []).find((n) => n.testDetailId === row.id);
    return { noReport: !!saved, reason: saved?.reason || "" };
  };
  const saveNoReport = async (row, on, reason = "") => {
    try {
      await axios.put(`${serverBaseAddress}/api/ts1/tests/${row.id}/no-report`, { noReport: on, reason });
      setNoReportLocal((m) => ({ ...m, [row.id]: { noReport: on, reason: on ? reason.trim() : "" } }));
      setNoReportFor(null);
      refreshWorkflow();
      toast.success(on ? "Marked: no report needed (R&D)" : "The test needs a report again");
    } catch (err) {
      toast.error(errorText(err));
    }
  };

  const isAdminOrAccounts =
    loggedInUserDepartment === "Administration" ||
    loggedInUserDepartment === "Accounts";
  const isLabManager = loggedInUserRole === "Lab Manager";
  // EUT / test tables and editing: ticked per department or role in Users & Access (Other access)
  const canSeeTestTables = hasAccess(access, "ts1_jc_test_tables");
  // Editing goes with the same tick as the tables (Users & Access, Other access)
  const canEditJC = isLabManager || canSeeTestTables;
  // A closed job card: Administration, the Lab Manager, Accounts, Reports and Quality may edit it
  // (the server checks this too)
  const canEditClosed = canEditClosedJobcard({
    department: loggedInUserDepartment,
    role: loggedInUserRole,
    isAdmin: !!access?.isAdmin,
  });
  const isClosedJc = ["Closed", "Close"].includes(jcStatus);
  const disableEditButton = !canEditJC || (isClosedJc && !canEditClosed);

  const eutTableHeaderNames = [
    "Sl No",
    "Nomenclature/Eut Description",
    "Quantity",
    "Part Number",
    "Model Number",
    "Serial Number",
  ];

  const testsTableHeaderNames = [
    "Sl No",
    "Test Name",
    "Test Type",
    "Test Standard",
    "Test Profile",
  ];

  const testPerformedTableHeaderNames = [
    "Sl No",
    "Test Name",
    "Test Chamber",
    "EUT Serial Number",
    "Test Standard",
    "Test Started By",
    "Test Started Date & Time",
    "Test Ended Date & Time",
    "Test Duration",
    "Actual Test Duration",
    "Unit",
    "Test Ended By",
    "Remarks",
    "Test Photos on BEA NAS",
    "Test Graphs & Test End Photos on BEA NAS",
    "Test Reviewed By",

    // "Report Prepartion Status",
    "Test Report Delivery Instructions",
    "Report Number",
    "Report Prepared By",
    "NABL Uploaded",
    "Report Delivery Status",
    "Report",
  ];

  const tableHeaderStyle = {
    background: "linear-gradient(90deg, #003366 0%, #006699 100%)",
  };
  const tableCellStyle = { color: "white", fontWeight: 600, whiteSpace: "nowrap", borderBottom: 0 };

  // const navigate = useNavigate();

  const onEditJC = (item) => {
    onEdit(item);
  };

  // Job card fields for the report, from the saved row (dates stay dates, so the
  // report formats them itself)
  const jobcardFields = () => {
    const j = jobcard || {};
    return {
      jcNumber: jcNumber,
      jcCategory: jcCategory,
      srfNumber: j.srf_number || "",
      dcNumber: j.dcform_number || "",
      poNumber: j.po_number || "",
      jcOpenDate: j.jc_open_date || "",
      srfDate: j.srf_date || "",
      itemReceivedDate: j.item_received_date || "",
      jcCloseDate: j.jc_closed_date || "",
      jcStatus: j.jc_status || jcStatus || "",
      companyName: j.company_name || "",
      companyAddress: j.company_address || "",
      customerName: j.customer_name || "",
      customerEmail: j.customer_email || "",
      customerNumber: j.customer_number || "",
      projectName: j.project_name || "",
      testCategory: j.test_category || "",
      testDiscipline: j.test_discipline || "",
      typeOfRequest: j.type_of_request || "",
      jcCreatedBy: j.jc_created_by || "",
      testInstructions: j.test_instructions || "",
      sampleCondition: j.sample_condition || "",
      reportType: j.report_type || "",
      observations: j.observations || "",
    };
  };

  // Report number, NABL, chambers, logo... filled in from the job card / last issue. The report is
  // kept under `anchor`; `rows` are all its test rows in the order they print (chambers, test codes)
  const loadReportPrefill = async (anchor, rows = [anchor]) => {
    if (!anchor?.id) return null;
    const ids = rows.map((r) => r?.id).filter(Boolean);
    const others = ids.filter((id) => id !== anchor.id);
    try {
      const res = await axios.get(`${serverBaseAddress}/api/ts1/report-context/${anchor.id}`, {
        params: others.length ? { with: others.join(","), order: ids.join(",") } : {},
      });
      return res.data;
    } catch (error) {
      console.error("Error loading report data:", error);
      return null;
    }
  };

  const rowIndexOf = (id) => testDetailsRows.findIndex((r) => r.id === Number(id));
  const rowNumbers = (indices) => indices.map((i) => i + 1).join(", ");

  // The job card data of a report of these test rows (indices, in print order)
  const reportDataOf = (indices, anchor) => {
    const rows = indices.map((i) => testDetailsRows[i]);
    return prepareReportData({
      ...jobcardFields(),
      eutRows: eutRows || [],
      testRows: testRows || [],
      testDetailsRows: testDetailsRows || [],
      // several rows: an ESS test, batches of a test, or different tests in a single report
      ...(rows.length > 1 ? { isESSReport: rows.every((r) => r?.testCategory === "ESS"), essTestRows: rows } : {}),
      // the row the report is kept under (its photos, Word versions, stages), wherever it prints
      currentTestRow: testDetailsRows[anchor],
      currentTestRowIndex: anchor,
    });
  };

  // The test rows of a report in print order. The builder's saved work comes first: it can have
  // tests added, taken out or moved since the last draft (rowsSet), or rows from before the first draft.
  const rowsOfReport = (known, anchor, prefill) => {
    const content = prefill?.saved?.data?.content || prefill?.last?.content;
    const inTable = (content?.rows || []).map((r) => rowIndexOf(r?.testId));
    const filledFor = (content?.testIds || []).map(rowIndexOf);
    const mine = madeReportOf(testDetailsRows[anchor]);
    const free = (i) => {
      const other = madeReportOf(testDetailsRows[i]);
      return !other || (mine && other.testDetailId === mine.testDetailId);
    };
    const all = content?.rowsSet ? [...inTable, ...filledFor] : [...inTable, ...known];
    const list = [...new Set(all)].filter((i) => i >= 0 && (known.includes(i) || free(i)));
    return list.includes(anchor) ? list : [anchor, ...list];
  };

  // The photos and graphs of a report of one test, when more tests join it: they are that test's
  const givePhotosTo = async (anchorId) => {
    const own = batchGroup(anchorId);
    const loose = (await listPhotos(anchorId)).filter((p) => p.phase !== "annex" && batchOfGroup(p.group) == null);
    await Promise.all(
      loose.map((p) => {
        const sample = String(p.group || "").trim();
        // its sample's name stays readable as the photo's label
        return updatePhoto(p.id, { group: own, ...(sample && p.phase !== "graph" && !String(p.label || "").trim() ? { label: sample } : {}) });
      }),
    );
  };

  /**
   * Open the report builder.
   * @param {number[]} indices - the test rows in print order
   * @param {number} anchor - the row the report is kept under
   * @param {object} prefill - already loaded for the same rows
   * @param {object} was - its tests or their order were changed: { indices, prefill } until now
   */
  const openBuilder = async (indices, { anchor, prefill = null, was = null }) => {
    const row = testDetailsRows[anchor];
    const rows = indices.map((i) => testDetailsRows[i]);
    const next = prefill || (await loadReportPrefill(row, rows));
    const data = reportDataOf(indices, anchor);
    if (was) {
      const before = reportDataOf(was.indices, anchor);
      data.rowsChange = {
        tests: before.reportTests,
        euts: before.currentTestEutRows,
        testCode: was.prefill?.suggested?.testCode || "",
        chambers: was.prefill?.suggested?.chambers || [],
      };
      if (was.indices.length === 1 && indices.length > 1 && row?.id) {
        try {
          await givePhotosTo(row.id);
        } catch (error) {
          console.error("Error moving the photos:", error);
          toast.warning("The photos already added could not be put under their test. Please move them in the Photos step.", { autoClose: 10000 });
        }
      }
    }
    setLastReportConfig(null);
    setReportPrefill(next);
    setPendingReportData(data);
    setConfigDialogOpen(true);
  };

  // A report already made, or a test row alone: with the rows and the order it has now
  const openReportOf = async (known, anchor) => {
    let prefill = await loadReportPrefill(testDetailsRows[anchor], known.map((i) => testDetailsRows[i]));
    const indices = rowsOfReport(known, anchor, prefill);
    if (indices.join() !== known.join()) {
      const more = indices.filter((i) => !known.includes(i));
      if (more.length) toast.info(`The saved report covers test rows ${rowNumbers(indices)}: opening it as one report.`, { autoClose: 7000 });
      prefill = null; // chambers and test codes of all its rows
    }
    return openBuilder(indices, { anchor, prefill });
  };

  const handleGenerateReport = (rowIndex) => openReportOf([rowIndex], rowIndex);

  // From a report's panel: open the report dialog for its rows (a new draft)
  const reportRows = (report) => {
    const known = (report.testIds?.length ? report.testIds : [report.testDetailId]).map(rowIndexOf).filter((i) => i >= 0);
    const anchor = rowIndexOf(report.testDetailId);
    return { known, anchor: anchor >= 0 ? anchor : known[0] };
  };
  const handleGenerateDraftFor = (report) => {
    const { known, anchor } = reportRows(report);
    if (!known.length) {
      toast.error(
        "The test rows of this report were not found. Reopen the job card.",
      );
      return;
    }
    openReportOf(known, anchor);
  };

  // ---- "Tests in this report": add, take out or arrange its tests ----
  // { indices, anchor, prefill } of a report, or { ticks: true, indices } of the rows ticked for a new one
  const [testsFor, setTestsFor] = useState(null);
  const arrangeReport = async (report) => {
    const { known, anchor } = reportRows(report);
    if (!known.length) return;
    let prefill = await loadReportPrefill(testDetailsRows[anchor], known.map((i) => testDetailsRows[i]));
    const indices = rowsOfReport(known, anchor, prefill);
    if (indices.join() !== known.join()) prefill = await loadReportPrefill(testDetailsRows[anchor], indices.map((i) => testDetailsRows[i]));
    setTestsFor({ indices, anchor, prefill });
  };
  // from the open builder; tableIds: the test rows of Table 03, in the order it has now
  const arrangeOpenReport = (tableIds = []) => {
    const own = (pendingReportData?.reportTests || []).map((t) => rowIndexOf(t.id));
    const indices = [...new Set([...tableIds.map(rowIndexOf).filter((i) => own.includes(i)), ...own])].filter((i) => i >= 0);
    setTestsFor({ indices, anchor: rowIndexOf(pendingReportData?.currentTestRow?.id), prefill: reportPrefill });
  };
  const applyTests = async (order) => {
    const { ticks, indices, anchor, prefill } = testsFor;
    setTestsFor(null);
    if (ticks) {
      setSelectedESSTests(order);
      return;
    }
    setConfigDialogOpen(false); // it opens again with the other tests (its work is saved)
    await openBuilder(order, { anchor, was: { indices, prefill } });
  };
  const testsDialogRows = () =>
    (testDetailsRows || [])
      .map((row, index) => {
        const other = madeReportOf(row);
        const mine = !testsFor?.ticks && other && other.testDetailId === testDetailsRows[testsFor?.anchor]?.id;
        const blocked = !row.id
          ? "Save the job card first"
          : row.endDate === null || Number(row.duration) === 0
            ? "The test is not finished"
            : noReportOf(row).noReport
              ? "No report (R&D)"
              : other && !mine
                ? `In report ${other.reportNumber || "of another test"}`
                : "";
        return { index, name: row.testName || "Test", details: [row.testChamber, row.eutSerialNo && `S/N ${row.eutSerialNo}`].filter(Boolean).join(" · "), blocked };
      });
  const testsWarning = () => {
    const stage = testsFor && !testsFor.ticks ? madeReportOf(testDetailsRows[testsFor.anchor])?.stage : "";
    if (stage === "in_review") return "This report is being reviewed. Generate the draft again, and tell the reviewer that its tests changed.";
    if (["reviewed", "draft_sent", "accepted"].includes(stage))
      return "This report was already reviewed. With other tests in it, it goes back to Prepared when the draft is generated, and is reviewed again.";
    return "";
  };

  // From the Reports board: the report window opens once the job card and its reports are loaded
  useEffect(() => {
    if (
      !openReportFor ||
      !jobcard ||
      !workflow ||
      !testDetailsRows?.some((r) => r.id === openReportFor)
    )
      return;
    onReportOpened?.();
    handleGenerateDraftFor(
      reportForRow(workflow.reports, openReportFor, workflow.toPrepare) || {
        testDetailId: openReportFor,
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openReportFor, jobcard, workflow, testDetailsRows]);

  // The report's tests in the order of Table 03 (it can be changed in the builder)
  const inTableOrder = (data, content) => {
    const ids = (content?.rows || []).map((r) => String(r?.testId));
    const place = (t) => (ids.includes(String(t.id)) ? ids.indexOf(String(t.id)) : ids.length);
    const sorted = (list) => [...(list || [])].sort((a, b) => place(a) - place(b));
    return { ...data, reportTests: sorted(data.reportTests), reportTestRows: sorted(data.reportTestRows) };
  };

  // The draft from the builder's config: company logo (Report images), the report's photos
  // (kept on the server) and the job card data. Used by "Generate the draft" and the live preview.
  const buildDraft = async (reportConfig) => {
    const testDetailId = pendingReportData?.currentTestRow?.id;
    const [assets, photos] = await Promise.all([
      loadReportAssets({ date: reportConfig.originalReportIssueDateISO }),
      testDetailId ? loadReportPhotos(testDetailId) : Promise.resolve([]),
    ]);
    return GenerateReportDocument(inTableOrder(pendingReportData, reportConfig.content), {
      ...reportConfig,
      assets,
      photos: photosInReport(reportConfig.content, photos),
      issue: { kind: "draft" },
    });
  };

  // Handler for report config confirmation
  const handleReportConfigConfirm = async (reportConfig) => {
    setConfigDialogOpen(false);

    if (!pendingReportData) {
      alert("No report data available. Please try again.");
      return;
    }

    let made;
    try {
      made = await buildDraft(reportConfig);
    } catch (error) {
      toast.error(errorText(error, "Could not make the report"), {
        autoClose: 10000,
      });
      setConfigDialogOpen(true);
      return;
    }

    try {
      // Store the config for the Previous button
      setLastReportConfig(reportConfig);

      // The draft (marked DRAFT, no signatures)
      const { blob, fileName } = made;

      // Set the preview modal state
      setPreviewDocumentBlob(blob);
      setPreviewFileName(fileName);
      setPreviewModalOpen(true);

      // Record it in the report register (number, ULR, chambers...) for next time
      const testDetailId = pendingReportData.currentTestRow?.id;
      if (testDetailId) {
        axios
          .post(
            `${serverBaseAddress}/api/ts1/report-register/${testDetailId}`,
            {
              reportNumber: reportConfig.testReportNumber,
              ulrNumber:
                reportConfig.reportType === "NABL"
                  ? reportConfig.ulrNumber
                  : "",
              reportType: reportConfig.reportType,
              testCode: reportConfig.testCode,
              issueDate: reportConfig.originalReportIssueDateISO || null,
              chambers: reportConfig.chambers,
              // layout, Table 02 rows, specifications and notes: the next draft starts from them
              content: reportConfig.content,
              // the same draft version updated, unless a new version was asked for
              replace: !reportConfig.newVersion,
              // every test row it covers, in the order they print
              testIds: inTableOrder(pendingReportData, reportConfig.content).reportTests
                .map((t) => t.id)
                .filter(Boolean),
              testName: (() => {
                const tests = inTableOrder(pendingReportData, reportConfig.content).reportTests;
                const names = [...new Set(tests.map((t) => t.testName).filter(Boolean))].join(", ");
                if (tests.length && tests.every((t) => t.testCategory === "ESS")) return `ESS: ${tests.map((t) => t.testName).join(", ")}`.slice(0, 1000);
                // batches of a test in one report
                if (tests.length > 1) return `${names} (${tests.length} test rows)`.slice(0, 1000);
                return pendingReportData.currentTestRow?.testName || "";
              })(),
            },
          )
          // ...and keep the Word file itself as a version of the report
          .then((res) => {
            if (res.data.warning)
              toast.warning(res.data.warning, { autoClose: 8000 });
            return uploadReportFile(
              testDetailId,
              blob,
              { kind: "draft", source: "generated", replace: res.data.replaced ? "1" : undefined },
              fileName,
            );
          })
          .then((saved) => {
            toast.success(
              saved.replaced
                ? `Draft version ${saved.version} updated in Lab Bee`
                : `Draft saved in Lab Bee (Word version ${saved.version})`,
              { autoClose: 3000 },
            );
            refreshWorkflow();
          })
          .catch((error) => {
            console.error("Error saving the draft:", error);
            toast.error(
              errorText(
                error,
                "The draft was made but could not be saved in Lab Bee",
              ),
            );
          });
      }

      // Don't clear pendingReportData - keep it for Previous button
      // setPendingReportData(null);
    } catch (error) {
      console.error("Error generating report:", error);
      toast.error("Could not generate the report");
      // Don't clear pending data on error either
    }
  };

  // Handler for config dialog cancellation
  const handleReportConfigCancel = () => {
    setConfigDialogOpen(false);
    setPendingReportData(null);
    setReportPrefill(null);
  };

  // Handler for closing preview modal
  const handleClosePreviewModal = () => {
    setPreviewModalOpen(false);
    // Clear the blob after a delay to allow smooth closing animation
    setTimeout(() => {
      setPreviewDocumentBlob(null);
      setPreviewFileName("");
      // Clear all data when fully closing
      setPendingReportData(null);
      setLastReportConfig(null);
    }, 300);
  };

  // Handler for Previous button in preview modal
  const handlePreviewPrevious = () => {
    // Close preview modal
    setPreviewModalOpen(false);
    setPreviewDocumentBlob(null);
    setPreviewFileName("");

    // Reopen config dialog with last config
    setConfigDialogOpen(true);
  };

  // ---------- Attached document handlers ----------

  // Build the serve URL for an attachment (uses the timestamped file basename)
  const getAttachmentUrl = (file) => {
    const fileName = file.file_path.split("/").pop();
    return `${serverBaseAddress}/api/FilesUploaded/${encodeURIComponent(
      fileName,
    )}`;
  };

  // Fetch an attachment and preview it inline in a dialog
  const handleViewAttachment = async (file) => {
    if (!file?.file_path) {
      toast.error("File path not found");
      return;
    }

    const fileName = file.file_name || file.file_path.split("/").pop();
    const fileType = (fileName.split(".").pop() || "").toLowerCase();

    setAttachmentLoading(true);
    setAttachmentName(fileName);
    setAttachmentType(fileType);
    setAttachmentPreviewOpen(true);
    setAttachmentBlob(null);

    try {
      const response = await axios.get(getAttachmentUrl(file), {
        responseType: "blob",
      });
      setAttachmentBlob(response.data);
    } catch (error) {
      console.error("Error loading attachment preview:", error);
      toast.error("Failed to load the attached file");
      setAttachmentPreviewOpen(false);
    } finally {
      setAttachmentLoading(false);
    }
  };

  // Download an attachment as a file
  const handleDownloadAttachment = async (file) => {
    if (!file?.file_path) {
      toast.error("File path not found");
      return;
    }
    try {
      const response = await axios.get(getAttachmentUrl(file), {
        responseType: "blob",
      });
      const downloadUrl = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement("a");
      link.href = downloadUrl;
      link.setAttribute(
        "download",
        file.file_name || file.file_path.split("/").pop(),
      );
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(downloadUrl);
    } catch (error) {
      console.error("Error downloading attachment:", error);
      toast.error("Failed to download the attached file");
    }
  };

  // Close the attachment preview dialog
  const closeAttachmentPreview = () => {
    setAttachmentPreviewOpen(false);
    setAttachmentBlob(null);
    setAttachmentName("");
    setAttachmentType("");
  };

  //Handle ESS checkbox :
  const handleESSCheckboxChange = (rowIndex, isChecked) => {
    if (isChecked) {
      setSelectedESSTests((prev) => [...prev, rowIndex]);
    } else {
      setSelectedESSTests((prev) => prev.filter((i) => i !== rowIndex));
    }
  };

  // One report of the ticked rows, in the order they were ticked. It is kept under the first of
  // them in the job card; work already saved there for more rows keeps those too.
  const handleGenerateESSTestReport = async () => {
    const chosen = selectedESSTests;
    if (!chosen.length) {
      toast.warning("Tick the tests to put in one report first.");
      return;
    }
    const anchor = Math.min(...chosen);
    const rowsAt = (list) => list.map((i) => testDetailsRows[i]);
    const prefill = await loadReportPrefill(testDetailsRows[anchor], rowsAt(chosen));
    const saved = prefill?.saved?.data?.content || prefill?.last?.content;
    if (!saved?.rows?.length) {
      await openBuilder(chosen, { anchor, prefill });
      return;
    }
    const before = rowsOfReport([anchor], anchor, prefill);
    const extra = before.filter((i) => !chosen.includes(i));
    if (extra.length) toast.info(`The saved report also has test row${extra.length > 1 ? "s" : ""} ${rowNumbers(extra)}: added to this report.`, { autoClose: 7000 });
    const indices = [...chosen, ...extra];
    if (indices.join() === before.join()) await openBuilder(indices, { anchor });
    else await openBuilder(indices, { anchor, was: { indices: before, prefill: await loadReportPrefill(testDetailsRows[anchor], rowsAt(before)) } });
  };

  // ---- The Report column ----
  // A row with a report (alone or with other rows): open it; else Report (this row alone) and a
  // tick box to put several rows (batches, ESS) in one report, made from the bar above the table.
  const madeReportOf = (row) => (workflow ? reportForRow(workflow.reports || [], row.id) : null);
  const rowNoOf = (id) => (testDetailsRows || []).findIndex((r) => r.id === id) + 1;
  const [clearedNumbers, setClearedNumbers] = useState({}); // rows whose report was deleted here
  const reportNumberOf = (row) => madeReportOf(row)?.reportNumber || (clearedNumbers[row.id] ? "" : row.reportNumber);

  // ticked rows that got a report meanwhile are no longer ticked
  useEffect(() => {
    if (!workflow) return;
    setSelectedESSTests((list) => list.filter((i) => testDetailsRows?.[i] && !reportForRow(workflow.reports || [], testDetailsRows[i].id)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workflow]);

  // "Tests in this report" in the builder: not for an issued final, nor a job card with one test
  const openedRow = pendingReportData?.currentTestRow;
  const canArrange = !!openedRow?.id && (testDetailsRows || []).length > 1 && madeReportOf(openedRow)?.stage !== "final_issued";

  const combineBar = () => {
    const ticked = selectedESSTests; // in the order they were ticked
    if (!ticked.length) return null;
    const allEss = ticked.every((i) => testDetailsRows[i]?.testCategory === "ESS");
    const rowsText = ticked.map((i) => i + 1).join(", ");
    return (
      <Alert
        severity="info"
        icon={<AssignmentIcon />}
        sx={{ mx: 2, mt: 1, alignItems: "center" }}
        action={
          <Stack direction="row" spacing={1}>
            <Button size="small" color="inherit" onClick={() => setSelectedESSTests([])}>
              Clear
            </Button>
            {ticked.length > 1 && (
              <Button size="small" color="inherit" onClick={() => setTestsFor({ ticks: true, indices: ticked, anchor: null })} sx={{ whiteSpace: "nowrap" }}>
                Change order
              </Button>
            )}
            <Button size="small" variant="contained" disabled={ticked.length < 2} onClick={() => handleGenerateESSTestReport()} sx={{ whiteSpace: "nowrap" }}>
              {allEss ? "Make the ESS report" : "Make one report"} ({ticked.length})
            </Button>
          </Stack>
        }
      >
        {ticked.length < 2
          ? `Row ${rowsText} ticked. Tick the other rows (batches, or other tests) that go in the same report.`
          : `One report. The tests print in the order you ticked them: rows ${rowsText}.`}
      </Alert>
    );
  };

  const reportCell = (row, index) => {
    const noReport = noReportOf(row);
    if (noReport.noReport)
      return (
        // R&D test: no test report needed
        <Box sx={{ maxWidth: 220 }}>
          <Chip size="small" color="secondary" variant="outlined" label="No report (R&D)" />
          {noReport.reason && (
            <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 0.5, whiteSpace: "pre-wrap" }}>
              {noReport.reason}
            </Typography>
          )}
          {row.id && !disableEditButton && (
            <Button size="small" sx={{ mt: 0.25 }} onClick={() => saveNoReport(row, false)}>
              Report needed
            </Button>
          )}
        </Box>
      );
    const finished = !(row.endDate === null || Number(row.duration) === 0);
    const report = madeReportOf(row);
    const rowsOfReport = report ? (report.testIds?.length ? report.testIds : [report.testDetailId]).map(rowNoOf).filter((n) => n > 0) : [];
    const ticked = selectedESSTests.includes(index);
    const status = workflow ? reportForRow(workflow.reports || [], row.id, workflow.toPrepare) : null;
    const canDelete = report && access?.isAdmin && !["final_issued", "withdrawn"].includes(report.stage);
    return (
      <Stack alignItems="center" spacing={0.5} sx={{ minWidth: 160 }}>
        {report ? (
          <>
            <Tooltip title={rowsOfReport.length > 1 ? "Open the report of these test rows" : "Open this report"}>
              <Button variant="contained" size="small" onClick={() => handleGenerateDraftFor(report)}>
                Open report
              </Button>
            </Tooltip>
            {rowsOfReport.length > 1 && (
              <Chip size="small" variant="outlined" color="primary" label={`One report · rows ${rowsOfReport.join(", ")}`} />
            )}
            {report.stage !== "final_issued" && testDetailsRows.length > 1 && (
              <Tooltip title="Add another test of this job card to this report, take one out, or change their order">
                <Button size="small" startIcon={<PlaylistAddIcon fontSize="small" />} sx={{ fontSize: 11, whiteSpace: "nowrap" }} onClick={() => arrangeReport(report)}>
                  Add / arrange tests
                </Button>
              </Tooltip>
            )}
          </>
        ) : (
          <>
            <Tooltip title={finished ? "Make the report of this test row alone" : "Complete the test to enable report generation"}>
              <span>
                <Button variant="contained" size="small" disabled={!finished} onClick={() => handleGenerateReport(index)}>
                  Report
                </Button>
              </span>
            </Tooltip>
            {finished && (
              <Tooltip title="Tick the test rows (batches, ESS stages) that go in one report, then press Make one report above the table">
                <FormControlLabel
                  sx={{ m: 0, "& .MuiFormControlLabel-label": { fontSize: 12 } }}
                  control={<Checkbox size="small" sx={{ p: 0.25 }} checked={ticked} onChange={(e) => handleESSCheckboxChange(index, e.target.checked)} />}
                  label="Add to one report"
                />
              </Tooltip>
            )}
          </>
        )}
        {status && (
          <ReportStageButton
            compact
            report={status}
            me={workflow.me}
            release={workflow.release}
            jcNumber={jcNumber}
            onChanged={refreshWorkflow}
            onGenerateDraft={handleGenerateDraftFor}
          />
        )}
        {!report && row.id && !disableEditButton && (!jcCategory || jcCategory === "TS1") && (
          <Tooltip title="Test done only for R&D: no test report is needed">
            <Button size="small" color="secondary" sx={{ fontSize: 11, whiteSpace: "nowrap" }} onClick={() => { setNoReportFor(row); setNoReportReason(""); }}>
              No report (R&D)
            </Button>
          </Tooltip>
        )}
        {canDelete && (
          <Tooltip title="Admin: delete this report (drafts, photos, graphs) to prepare it again">
            <Button size="small" color="error" startIcon={<DeleteOutlineIcon fontSize="small" />} sx={{ fontSize: 11 }} onClick={() => { setDeleteFor(report); setDeleteTyped(""); }}>
              Delete report
            </Button>
          </Tooltip>
        )}
      </Stack>
    );
  };

  // ---- Admin: delete a report to prepare it again ----
  const [deleteFor, setDeleteFor] = useState(null);
  const [deleteTyped, setDeleteTyped] = useState("");
  const [deleting, setDeleting] = useState(false);
  const deleteWord = String(deleteFor?.reportNumber || "").trim() || "DELETE";
  const deleteReport = async () => {
    setDeleting(true);
    try {
      const { data } = await axios.post(`${serverBaseAddress}/api/ts1/reports/${deleteFor.testDetailId}/delete`, { confirm: deleteTyped.trim() });
      const ids = deleteFor.testIds?.length ? deleteFor.testIds : [deleteFor.testDetailId];
      setClearedNumbers((m) => ({ ...m, ...Object.fromEntries(ids.map((id) => [id, true])) }));
      toast.success(`Report ${data.reportNumber || ""} deleted. Its test rows can be reported again.`);
      setDeleteFor(null);
      refreshWorkflow();
    } catch (err) {
      toast.error(errorText(err, "Could not delete the report"));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      <Dialog
        fullScreen
        open={open}
        onClose={onClose}
        TransitionComponent={Transition}
        scroll="body"
        PaperProps={{ sx: { bgcolor: "#f4f6fa" } }}
      >
        {/* Header: JC number, customer, status, owner */}
        <DialogTitle
          sx={{
            position: "sticky",
            top: 0,
            zIndex: 3,
            p: 0,
            color: "white",
            background: "linear-gradient(120deg, #002244 0%, #003366 45%, #006699 100%)",
            boxShadow: "0 2px 10px rgba(0,0,0,0.2)",
          }}
        >
          <Box sx={{ px: { xs: 2, sm: 3 }, py: { xs: 1.5, sm: 2 }, pr: 7 }}>
            <Stack direction="row" alignItems="center" spacing={1.5}>
              <Avatar sx={{ bgcolor: "rgba(255,255,255,0.15)", width: 44, height: 44, display: { xs: "none", sm: "flex" } }}>
                <AssignmentIcon />
              </Avatar>
              <Box sx={{ minWidth: 0, flex: 1 }}>
                <Typography variant="overline" sx={{ opacity: 0.75, lineHeight: 1.2 }}>
                  {jcCategory || "TS1"} job card
                </Typography>
                <Typography variant="h5" sx={{ fontWeight: 700, lineHeight: 1.2, wordBreak: "break-all" }}>
                  {jcNumber}
                </Typography>
                {jobcard?.company_name && (
                  <Typography variant="body2" sx={{ opacity: 0.85 }} noWrap>
                    {jobcard.company_name}
                  </Typography>
                )}
              </Box>
            </Stack>
            <Stack direction="row" spacing={1} sx={{ mt: 1.25, flexWrap: "wrap", rowGap: 1 }}>
              {jcStatus && <Chip size="small" color={STATUS_COLOR[jcStatus] || "default"} label={jcStatus} sx={{ fontWeight: 700 }} />}
              {jobcard?.jc_owner && (
                <Chip size="small" icon={<PersonIcon sx={{ color: "white !important" }} />} label={`Owner: ${jobcard.jc_owner}`} sx={{ color: "white", bgcolor: "rgba(255,255,255,0.15)" }} />
              )}
              {jobcard?.jc_open_date && dayjs(jobcard.jc_open_date).isValid() && (
                <Chip size="small" icon={<EventIcon sx={{ color: "white !important" }} />} label={`Opened ${dayjs(jobcard.jc_open_date).format("DD MMM YYYY")}`} sx={{ color: "white", bgcolor: "rgba(255,255,255,0.15)" }} />
              )}
              {testDetailsRows?.length > 0 && (
                <Chip
                  size="small"
                  icon={<FactCheckIcon sx={{ color: "white !important" }} />}
                  label={`${testDetailsRows.filter((r) => r.endDate).length} of ${testDetailsRows.length} tests ended`}
                  sx={{ color: "white", bgcolor: "rgba(255,255,255,0.15)" }}
                />
              )}
            </Stack>
          </Box>
          <IconButton
            aria-label="close"
            onClick={onClose}
            sx={{ position: "absolute", right: 12, top: 12, color: "white", bgcolor: "rgba(255,255,255,0.12)", "&:hover": { bgcolor: "rgba(255,255,255,0.25)" } }}
          >
            <CloseIcon />
          </IconButton>
        </DialogTitle>

        <Box sx={{ px: { xs: 1, sm: 3 }, pt: 2, pb: 3, maxWidth: 1600, mx: "auto" }}>
        {/* Job card details, in groups */}
        {(() => {
          const details = (primaryJCDetails || []).map((d) => ({ ...d, label: String(d.label).split(": ")[0] }));
          const used = new Set(DETAIL_GROUPS.flatMap((g) => g.labels).concat("Observations"));
          const observations = details.find((d) => d.label === "Observations");
          const other = details.filter((d) => !used.has(d.label));
          return (
            <Grid container spacing={2}>
              {DETAIL_GROUPS.map((g) => (
                <DetailCard key={g.title} title={g.title} icon={g.icon} items={g.labels.map((l) => details.find((d) => d.label === l)).filter(Boolean)} />
              ))}
              {other.length > 0 && <DetailCard title="Other details" icon={<InfoOutlinedIcon fontSize="small" />} items={other} wide />}
              {observations && <DetailCard title="Observations" icon={<NotesIcon fontSize="small" />} items={[{ ...observations, label: "Notes and findings" }]} wide />}
            </Grid>
          );
        })()}

        {/* Accounts' OK for the final reports, and the job card checklist (TS1) */}
        {workflow && (
          <FinalReleaseBox data={workflow} onChanged={refreshWorkflow} />
        )}
        {!workflow && workflowError && isAdminOrAccounts && (
          <Alert severity="warning" sx={{ mb: 2 }}>
            Reports and Accounts' OK for the final: {workflowError}
          </Alert>
        )}
        {workflow && (
          <JCChecklistPanel
            data={workflow}
            jcNumber={jcNumber}
            onChanged={refreshWorkflow}
          />
        )}

        {/* Attached Documents */}
        {attachedFiles && attachedFiles.length > 0 && (
          <TableContainer
            component={Paper}
            sx={sectionSx}
          >
            <Typography sx={sectionTitleSx}>
                    <AttachFileIcon fontSize="small" />
                    Attached Documents
                  </Typography>
            <Table
              size="small"
              aria-label="attached documents table"
              sx={tableSx}
            >
              <TableHead sx={tableHeaderStyle}>
                <TableRow>
                  <TableCell sx={tableCellStyle}>Sl No</TableCell>
                  <TableCell sx={tableCellStyle}>File Name</TableCell>
                  <TableCell sx={tableCellStyle} align="center">
                    Actions
                  </TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {attachedFiles.map((file, index) => (
                  <TableRow key={file.id || index}>
                    <TableCell>{index + 1}</TableCell>
                    <TableCell>
                      <Box
                        sx={{ display: "flex", alignItems: "center", gap: 1 }}
                      >
                        <AttachFileIcon fontSize="small" color="action" />
                        {file.file_name || file.file_path?.split("/").pop()}
                      </Box>
                    </TableCell>
                    <TableCell align="center">
                      <Tooltip title="View">
                        <IconButton
                          size="small"
                          color="primary"
                          onClick={() => handleViewAttachment(file)}
                        >
                          <VisibilityIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title="Download">
                        <IconButton
                          size="small"
                          color="success"
                          onClick={() => handleDownloadAttachment(file)}
                        >
                          <DownloadIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}

        {jcCategory === "TS1" &&
          canSeeTestTables && (
            <>
              {eutRows && eutRows.length > 0 && (
                <TableContainer
                  component={Paper}
                  sx={sectionSx}
                >
                  <Typography sx={sectionTitleSx}>
                    <Inventory2Icon fontSize="small" />
                    EUT Details
                  </Typography>
                  <Table
                    size="small"
                    aria-label="simple table"
                    sx={tableSx}
                  >
                    <TableHead sx={tableHeaderStyle}>
                      <TableRow>
                        {eutTableHeaderNames.map((name, index) => (
                          <TableCell key={index} sx={tableCellStyle}>
                            {name}
                          </TableCell>
                        ))}
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {eutRows.map((row, index) => (
                        <TableRow key={index}>
                          <TableCell> {index + 1}</TableCell>
                          <TableCell>
                            {" "}
                            {row.nomenclature}
                            {row.eutDescription}
                          </TableCell>
                          <TableCell>{row.qty}</TableCell>
                          <TableCell> {row.partNo}</TableCell>
                          <TableCell>{row.modelNo}</TableCell>
                          <TableCell> {row.serialNo}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}

              {testRows && testRows.length > 0 && (
                <TableContainer
                  component={Paper}
                  sx={sectionSx}
                >
                  <Typography sx={sectionTitleSx}>
                    <PlaylistAddCheckIcon fontSize="small" />
                    Tests Requested
                  </Typography>
                  <Table
                    size="small"
                    aria-label="simple table"
                    sx={tableSx}
                  >
                    <TableHead sx={tableHeaderStyle}>
                      <TableRow>
                        {testsTableHeaderNames.map((name, index) => (
                          <TableCell key={index} sx={tableCellStyle}>
                            {name}
                          </TableCell>
                        ))}
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {testRows.map((row, index) => (
                        <TableRow key={index}>
                          <TableCell>{index + 1}</TableCell>
                          <TableCell>{row.test}</TableCell>
                          <TableCell>{row.nabl}</TableCell>
                          <TableCell>{row.testStandard}</TableCell>
                          <TableCell>{row.testProfile}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}

              {testDetailsRows && testDetailsRows.length > 0 && combineBar()}
              {testDetailsRows && testDetailsRows.length > 0 && (
                <TableContainer
                  component={Paper}
                  sx={sectionSx}
                >
                  <Typography sx={sectionTitleSx}>
                    <FactCheckIcon fontSize="small" />
                    Tests Performed
                  </Typography>
                  <Table
                    size="small"
                    aria-label="simple table"
                    sx={tableSx}
                  >
                    <TableHead sx={tableHeaderStyle}>
                      <TableRow>
                        {testPerformedTableHeaderNames.map((name, index) => (
                          <TableCell key={index} sx={tableCellStyle}>
                            {name}
                          </TableCell>
                        ))}
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {testDetailsRows.map((row, index) => (
                        <TableRow key={index}>
                          <TableCell>{index + 1}</TableCell>
                          <TableCell>{row.testName}</TableCell>
                          <TableCell>{row.testChamber}</TableCell>
                          <TableCell>{row.eutSerialNo}</TableCell>
                          <TableCell>{row.standard}</TableCell>
                          <TableCell>{row.testStartedBy}</TableCell>
                          <TableCell>{formatDateTime(row.startDate)}</TableCell>
                          <TableCell>{formatDateTime(row.endDate)}</TableCell>
                          <TableCell>{row.duration}</TableCell>
                          <TableCell>{row.actualTestDuration}</TableCell>
                          <TableCell>{row.unit}</TableCell>
                          <TableCell>{row.testEndedBy}</TableCell>
                          <TableCell>{row.remarks}</TableCell>
                          <TableCell>{nasChip(row.photosOnNas)}</TableCell>
                          <TableCell>{nasChip(row.graphsOnNas)}</TableCell>
                          <TableCell>{row.testReviewedBy}</TableCell>
                          {/* <TableCell>{row.reportPreparationStatus}</TableCell> */}
                          <TableCell>{row.testReportInstructions}</TableCell>
                          <TableCell>{reportNumberOf(row)}</TableCell>
                          <TableCell>{row.preparedBy}</TableCell>
                          <TableCell>{row.nablUploaded}</TableCell>
                          <TableCell>{row.reportStatus}</TableCell>
                          <TableCell>
                            {reportCell(row, index)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}
            </>
          )}

        </Box>

        {/* Buttons for Edit/Update, View History, Download, and Close */}
        <Box
          sx={{
            position: "sticky",
            bottom: 0,
            zIndex: 3,
            display: "flex",
            justifyContent: "center",
            flexWrap: "wrap",
            alignItems: "center",
            gap: 0.5,
            pt: 1.25,
            px: 1,
            bgcolor: "rgba(255,255,255,0.92)",
            backdropFilter: "blur(6px)",
            borderTop: "1px solid",
            borderColor: "divider",
            boxShadow: "0 -2px 10px rgba(0,0,0,0.06)",
          }}
        >
          <Tooltip
            title={
              isClosedJc && !canEditClosed
                ? "This job card is closed. Only Administration, the Lab Manager, Accounts, Reports or Quality can edit it."
                : ""
            }
          >
            <span>
              <Button
                sx={{ borderRadius: 3, mx: 0.5, mb: 1, bgcolor: BRAND, "&:hover": { bgcolor: "#002244" } }}
                variant="contained"
                startIcon={<EditIcon />}
                onClick={onEditJC}
                disabled={disableEditButton}
              >
                Edit/Update
              </Button>
            </span>
          </Tooltip>

          {/* View History Button */}
          <Button
            sx={{ borderRadius: 3, mx: 0.5, mb: 1, color: BRAND, borderColor: BRAND }}
            variant="outlined"
            startIcon={<HistoryIcon />}
            onClick={() => setAuditHistoryOpen(true)}
          >
            View Change Log
          </Button>

          {/* Download JC Button */}
          {editJc ? <JobCardComponent id={jcId} /> : null}

          <Button
            sx={{ borderRadius: 3, mx: 0.5, mb: 1, color: "text.secondary" }}
            variant="text"
            startIcon={<CloseIcon />}
            onClick={() => onClose()}
          >
            Close
          </Button>
        </Box>
      </Dialog>

      {/* Report Configuration Dialog */}
      <ReportConfigDialogV2
        open={configDialogOpen}
        onClose={handleReportConfigCancel}
        onConfirm={handleReportConfigConfirm}
        initialConfig={lastReportConfig}
        prefill={reportPrefill}
        testCategory={pendingReportData?.currentTestRow?.testCategory || ""}
        reportTests={pendingReportData?.reportTests || []}
        eutRows={pendingReportData?.currentTestEutRows || []}
        allEutRows={pendingReportData?.eutRows || []}
        eutMatch={pendingReportData?.eutMatch || "serial"}
        eutNotFound={pendingReportData?.eutNotFound || []}
        testDetailId={pendingReportData?.currentTestRow?.id || null}
        reportData={pendingReportData}
        onChangeTests={canArrange ? arrangeOpenReport : null}
        onPreview={
          pendingReportData
            ? (cfg) => buildDraft(cfg).then((r) => r.blob)
            : null
        }
      />

      {testsFor && (
        <ReportTestsDialog
          open
          title={testsFor.ticks ? "Tests for the new report" : "Tests in this report"}
          tests={testsDialogRows()}
          current={testsFor.indices}
          locked={testsFor.ticks ? null : testsFor.anchor}
          warning={testsWarning()}
          applyText={testsFor.ticks ? "Use this order" : "Use these tests"}
          onApply={applyTests}
          onClose={() => setTestsFor(null)}
        />
      )}

      {/* Document Preview Modal */}
      <DocumentPreviewModal
        open={previewModalOpen}
        onClose={handleClosePreviewModal}
        onPrevious={handlePreviewPrevious}
        documentBlob={previewDocumentBlob}
        fileName={previewFileName}
        title="Test Report Preview"
      />

      {/* Loading indicator shown while an attachment is being fetched */}
      <Dialog
        open={attachmentPreviewOpen && attachmentLoading && !attachmentBlob}
      >
        <Box sx={{ display: "flex", alignItems: "center", gap: 2, p: 4 }}>
          <CircularProgress size={24} />
          <Typography variant="body1">Loading document...</Typography>
        </Box>
      </Dialog>

      {/* Attached Document Preview Modal (PDF / Word / image) */}
      {attachmentBlob && (
        <DocumentPreviewModal
          open={attachmentPreviewOpen}
          onClose={closeAttachmentPreview}
          documentBlob={attachmentBlob}
          fileName={attachmentName}
          fileType={attachmentType}
          title="Attached Document"
        />
      )}

      {/* R&D test: no report needed */}
      <Dialog open={!!deleteFor} onClose={() => !deleting && setDeleteFor(null)} maxWidth="sm" fullWidth>
        <DialogTitle>Delete report {deleteFor?.reportNumber || ""}?</DialogTitle>
        <DialogContent>
          <Alert severity="error" sx={{ mb: 2 }}>
            This deletes the report of test row{(deleteFor?.testIds || []).length > 1 ? "s" : ""}{" "}
            {(deleteFor?.testIds?.length ? deleteFor.testIds : [deleteFor?.testDetailId]).map(rowNoOf).filter((n) => n > 0).join(", ")}: all its Word drafts,
            its history and checklist ticks, the text saved in the report builder, and all its uploaded photos and graphs. It can't be undone.
            The test rows then show Report again, to prepare the report from the start.
          </Alert>
          <TextField
            fullWidth
            autoFocus
            size="small"
            label={`Type ${deleteWord} to confirm`}
            value={deleteTyped}
            onChange={(e) => setDeleteTyped(e.target.value)}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeleteFor(null)} disabled={deleting}>
            Cancel
          </Button>
          <Button color="error" variant="contained" disabled={deleting || deleteTyped.trim() !== deleteWord} onClick={deleteReport}>
            {deleting ? "Deleting..." : "Delete the report"}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={!!noReportFor} onClose={() => setNoReportFor(null)} maxWidth="xs" fullWidth>
        <DialogTitle>No report needed (R&amp;D)</DialogTitle>
        <DialogContent>
          <Typography variant="body2" sx={{ mb: 1.5 }}>
            {noReportFor?.testName || "This test"}: no test report will be prepared. It is left out of the reports to prepare and of
            "Final report issued for every test", so the job card can close without it.
          </Typography>
          <TextField
            label="Remark / reason (optional)"
            value={noReportReason}
            onChange={(e) => setNoReportReason(e.target.value)}
            fullWidth
            multiline
            minRows={2}
            autoFocus
            inputProps={{ maxLength: 1000 }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setNoReportFor(null)}>Cancel</Button>
          <Button variant="contained" color="secondary" onClick={() => saveNoReport(noReportFor, true, noReportReason)}>
            Mark no report
          </Button>
        </DialogActions>
      </Dialog>

      {/* Audit History Dialog */}
      <AuditHistoryDialog
        open={auditHistoryOpen}
        onClose={() => setAuditHistoryOpen(false)}
        jcNumber={jcNumber}
      />
    </>
  );
}

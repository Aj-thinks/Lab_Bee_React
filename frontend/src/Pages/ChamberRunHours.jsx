import { useEffect, useState, useCallback, useRef } from "react";
import {
  Box,
  Card,
  CardContent,
  Grid,
  Typography,
  Alert,
  CircularProgress,
  Button,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Avatar,
} from "@mui/material";
import {
  Speed,
  Engineering,
  Refresh,
  CalendarToday,
  Assessment,
  Clear,
  FileDownload,
  BuildCircle,
  EventAvailable,
} from "@mui/icons-material";
import axios from "axios";
import { serverBaseAddress } from "./APIPage";
import { toast } from "react-toastify";
import SearchBar from "../common/SearchBar";
import DateRangeFilter from "../common/DateRangeFilter";

import dayjs from "dayjs";
import EmptyCard from "../common/EmptyCard";
import * as XLSX from "xlsx";
import ChamberDisplayFilter from "../Slotbook/ChamberDisplayFilter";
import { HoursToCheck, RunHoursHelp } from "./RunHoursHelp";
import RunHoursCharts from "./RunHoursCharts";
import RunHoursTable from "./RunHoursTable";

/** Run hours and utilisation per chamber: TS1 (/chamber_run_hours) and TS2 (/emi_utilization) */
const ChamberRunHours = ({ lab = "TS1" }) => {
  const ts2 = lab === "TS2";
  // State management
  const [data, setData] = useState(null);
  const [filteredChambers, setFilteredChambers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Filter states
  const [selectedChamber, setSelectedChamber] = useState("all");
  const [dateRange, setDateRange] = useState({ startDate: "", endDate: "" });

  // Search state
  const [searchInputText, setSearchInputText] = useState("");

  // a slow answer for an earlier choice must not replace the one asked for last
  const asked = useRef(0);

  // Fetch lifetime data with date range and chamber filtering
  const fetchLifetimeData = useCallback(async () => {
    const no = ++asked.current;
    try {
      setLoading(true);
      setError(null);

      const params = new URLSearchParams();

      if (selectedChamber !== "all") {
        params.append("chamber", selectedChamber);
      }

      if (dateRange.startDate) {
        params.append("startDate", dateRange.startDate);
      }

      if (dateRange.endDate) {
        params.append("endDate", dateRange.endDate);
      }

      const response = await axios.get(
        `${serverBaseAddress}/api/${ts2 ? "emi/machine-usage" : "chamber-lifetime-totals"}?${params.toString()}`,
      );

      if (no === asked.current) {
        setData(response.data);
        setFilteredChambers(response.data.chambers || []);
      }
    } catch (error) {
      if (no !== asked.current) return;
      console.error("Error fetching lifetime data:", error);
      setError(
        error.response?.data?.error || "Failed to fetch chamber lifetime data",
      );
      toast.error("Failed to fetch chamber data");
    } finally {
      if (no === asked.current) setLoading(false);
    }
  }, [ts2, selectedChamber, dateRange.startDate, dateRange.endDate]);

  // Initialize component
  useEffect(() => {
    fetchLifetimeData();
  }, [fetchLifetimeData]);

  // Filter data based on search input
  useEffect(() => {
    if (!data?.chambers) return;

    if (!searchInputText) {
      setFilteredChambers(data.chambers);
    } else {
      const filtered = data.chambers.filter((chamber) =>
        chamber.name.toLowerCase().includes(searchInputText.toLowerCase()),
      );
      setFilteredChambers(filtered);
    }
  }, [searchInputText, data]);

  // Event handlers

  const handleRefresh = () => {
    fetchLifetimeData();
    toast.info("Refreshing chamber data...");
  };

  const handleChamberChange = (event) => {
    setSelectedChamber(event.target.value);
  };

  // Date range handlers (following Financials.jsx pattern)
  const handleDateRangeChange = (selectedDateRange) => {
    const startDate = selectedDateRange?.startDate;
    const endDate = selectedDateRange?.endDate;

    const formattedStartDate =
      startDate && dayjs(startDate).isValid()
        ? dayjs(startDate).format("YYYY-MM-DD")
        : "";
    const formattedEndDate =
      endDate && dayjs(endDate).isValid()
        ? dayjs(endDate).format("YYYY-MM-DD")
        : "";

    if ((startDate && !formattedStartDate) || (endDate && !formattedEndDate)) {
      toast.error("Invalid date range selected");
      return;
    }

    setDateRange({
      startDate: formattedStartDate,
      endDate: formattedEndDate,
    });

    toast.success("Date range applied successfully");
  };

  // TS1: the machines shown on this page, the same for everyone (chambers only, until changed)
  const saveShown = async (hidden) => {
    const keys = data.machines.map((m) => m.key);
    const res = await axios.put(`${serverBaseAddress}/api/chamber-run-hours/shown`, { keys, hidden });
    if (hidden.includes(selectedChamber)) setSelectedChamber("all");
    else fetchLifetimeData();
    return res.data.hidden;
  };

  const handleClearDateRange = () => {
    setDateRange({ startDate: "", endDate: "" });
    toast.info("Date range cleared");
  };

  const handleExportToExcel = () => {
    if (filteredChambers.length === 0) {
      toast.info("No chamber data available to export");
      return;
    }

    const exportRows = filteredChambers.map((chamber, index) => ({
      "SL No": index + 1,
      "Chamber Name": chamber.name,
      "Total Run Hours": chamber.totalRunHours,
      "Total Tests": chamber.totalTests,
      "Avg Test Duration": chamber.avgTestDuration,
      "First Test": chamber.firstTestMonth,
      "Last Test": chamber.lastTestMonth,
      "Hours running (overlaps once)": chamber.busyHours,
      "Hours in the period": data?.summary?.dateRange?.availableHours,
      "Utilization %": chamber.utilizationPercent,
      "Utilization Level": chamber.utilizationLevel,
      "Bookings": chamber.bookings,
      "Booked hours": chamber.bookedHours,
      "Booked %": chamber.bookedPercent,
      "Booked without a test (hours)": chamber.bookedUnusedHours,
      ...(ts2
        ? {}
        : {
            "Breakdowns": chamber.breakdowns,
            "Downtime (hours)": chamber.downtimeHours,
            "Availability %": chamber.availabilityPercent,
          }),
      "Avg Hours/Month": chamber.avgRunHoursPerMonth,
    }));

    const worksheet = XLSX.utils.json_to_sheet(exportRows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Chamber Run Hours");

    const chamberSuffix =
      selectedChamber !== "all" ? `_${filteredChambers[0]?.name}` : "_all-chambers";
    const dateSuffix =
      dateRange.startDate || dateRange.endDate
        ? `_${dateRange.startDate || "start"}_to_${dateRange.endDate || "end"}`
        : "_full-data";

    XLSX.writeFile(
      workbook,
      `${ts2 ? "ts2-" : ""}chamber-run-hours${chamberSuffix}${dateSuffix}.xlsx`,
    );
    toast.success("Excel file exported successfully");
  };

  // Search handlers
  const onChangeOfSearchInput = (e) => {
    setSearchInputText(e.target.value);
  };

  const onClearSearchInput = () => {
    setSearchInputText("");
  };

  // Get available chamber options from loaded data
  // (every chamber, also while one is selected)
  const availableChamberOptions = data?.options || [];

  // Get summary data
  const summary = data?.summary || {
    totalChambers: 0,
    totalRunHours: 0,
    totalTests: 0,
    avgRunHoursPerChamber: 0,
    avgUtilization: 0,
  };
  const since = summary.dateRange ? dayjs(summary.dateRange.start).format("DD MMM YYYY") : "the start";
  const hasActiveDateFilter = Boolean(dateRange.startDate || dateRange.endDate);

  const emptyStateMessage = searchInputText
    ? `No chambers found matching "${searchInputText}"`
    : hasActiveDateFilter
      ? "No data available for the selected date range"
      : "No chamber data found for selected criteria";

  // only the first time: later the filters stay in place while the figures load
  if (loading && !data) {
    return (
      <Box
        sx={{
          display: "flex",
          justifyContent: "center",
          alignItems: "center",
          height: "400px",
        }}
      >
        <CircularProgress />
        <Typography sx={{ ml: 2 }}>Loading chamber data...</Typography>
      </Box>
    );
  }

  return (
    <Box sx={{ p: 2 }}>
      {/* Header */}
      <Box sx={{ mb: 3, display: "flex", gap: 2, alignItems: "flex-start", flexDirection: { xs: "column-reverse", sm: "row" }, textAlign: "left" }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography
          variant="h5"
          sx={{ mb: 1, fontWeight: "bold", color: "#003366" }}
        >
          {ts2 ? "TS2 Machine Utilization" : "Chamber Run Hours Analysis"}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {hasActiveDateFilter
            ? `Data Period: ${summary?.dateRange?.start || dateRange.startDate} to ${summary?.dateRange?.end || dateRange.endDate}`
            : "Comprehensive lifetime statistics for all chambers"}
        </Typography>
        <Typography variant="caption" color="text.secondary">
          {ts2
            ? "Run hours are the actual test durations in the TS2 job cards; a test without a chamber counts for the one in the job card's slot booking. Only the hours inside the period, up to now, count. "
            : "Run hours are the actual test durations in the TS1 job cards. Names of the same chamber (TCC-1, TCC-01) are added together, and a test on VIB-1 & VIB-2 counts for both. Only the hours inside the period count. "}
          Utilization: the share of the period the chamber was running; tests in it at the same time count once.
        </Typography>
        </Box>
        <Box sx={{ flexShrink: 0, alignSelf: { xs: "flex-end", sm: "flex-start" } }}>
          <RunHoursHelp ts2={ts2} summary={summary} chambers={data?.chambers} />
        </Box>
      </Box>

      {ts2 && summary.testsWithoutChamber > 0 && (
        <Alert severity="warning" sx={{ mb: 3, textAlign: "left" }}>
          {summary.testsWithoutChamber} test(s) in this period are not counted: no chamber is chosen in the job card and no slot booking tells it. Choose the
          Chamber / Machine in Tests Performed of these job cards: {summary.jobcardsWithoutChamber.join(", ")}
          {summary.moreWithoutChamber ? ` and ${summary.moreWithoutChamber} more` : ""}
        </Alert>
      )}

      <HoursToCheck summary={data?.summary} />

      {error && (
        <Alert severity="error" sx={{ mb: 3 }}>
          {error}
        </Alert>
      )}

      {/* KPI Cards */}
      <Grid container spacing={3} sx={{ mb: 3 }}>
        <Grid item xs={12} sm={6} md>
          <KPICard
            title="Total Chambers"
            value={summary.totalChambers}
            icon={<Engineering />}
            color="#1976d2"
            subtitle={
              hasActiveDateFilter
                ? "For selected period"
                : `${(data?.chambers || []).filter((c) => c.totalTests).length} of them ran a test`
            }
          />
        </Grid>
        <Grid item xs={12} sm={6} md>
          <KPICard
            title="Total Run Hours"
            value={hoursText(summary.totalRunHours)}
            icon={<CalendarToday />}
            color="#4caf50"
            subtitle={
              hasActiveDateFilter
                ? `${summary?.dateRange?.totalDays || 0} days period`
                : `Since ${since}`
            }
          />
        </Grid>
        <Grid item xs={12} sm={6} md>
          <KPICard
            title="Average Utilization"
            value={`${summary.avgUtilization || 0}%`}
            icon={<Speed />}
            color="#2196f3"
            subtitle="Hours running ÷ 24 hours a day"
          />
        </Grid>
        <Grid item xs={12} sm={6} md>
          <KPICard
            title="Booked Hours"
            value={hoursText(summary.bookedHours)}
            icon={<EventAvailable />}
            color="#7b1fa2"
            subtitle={`${summary.bookings || 0} slot bookings, up to now`}
          />
        </Grid>
        {!ts2 && (
          <Grid item xs={12} sm={6} md>
            <KPICard
              title="Total Downtime"
              value={hoursText(summary.downtimeHours)}
              icon={<BuildCircle />}
              color="#d32f2f"
              subtitle={summary.avgAvailability == null ? "From Breakdowns & Spares" : `Average availability ${summary.avgAvailability}%`}
            />
          </Grid>
        )}
        <Grid item xs={12} sm={6} md>
          <KPICard
            title="Total Tests"
            value={summary.totalTests}
            icon={<Assessment />}
            color="#ff9800"
            subtitle={
              hasActiveDateFilter
                ? "For selected period"
                : `Since ${since}`
            }
          />
        </Grid>
      </Grid>

      {searchInputText && (
        <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: -2, mb: 2, textAlign: "left" }}>
          The figures above are of all chambers shown, not only the ones searched for.
        </Typography>
      )}

      {/* Single Row Filter Layout */}
      <Card
        sx={{
          mb: 3,
          p: 2,
          overflow: "visible",
        }}
      >
        <Typography variant="h6" sx={{ mb: 2, color: "#003366" }}>
          Filters
        </Typography>
        <Box
          sx={{
            display: "flex",
            gap: 2,
            alignItems: "center",
            flexWrap: "wrap",
          }}
        >
          {/* Chamber Selection Dropdown */}
          <FormControl size="small" sx={{ minWidth: 200 }}>
            <InputLabel>Select Chamber</InputLabel>
            <Select
              value={selectedChamber}
              onChange={handleChamberChange}
              label="Select Chamber"
            >
              <MenuItem value="all">All Chambers</MenuItem>
              {availableChamberOptions.map((chamber) => (
                <MenuItem key={chamber.value} value={chamber.value}>
                  {chamber.label}
                </MenuItem>
              ))}
            </Select>
          </FormControl>

          {!ts2 && data?.machines && (
            <ChamberDisplayFilter
              chambers={data.machines}
              hidden={data.machines.filter((m) => !m.shown).map((m) => m.key)}
              save={saveShown}
              intro="Tick the chambers shown on this page; the totals and averages are of these. Instruments (gauges, probes, sensors...) are not ticked to start with. This list is shared: everyone sees the same."
            />
          )}

          {/* Date Range Filter */}
          <DateRangeFilter
            onClickDateRangeSelectDoneButton={handleDateRangeChange}
            onClickDateRangeSelectClearButton={handleClearDateRange}
          />

          {/* Clear Filter Button */}
          {(dateRange.startDate || dateRange.endDate) && (
            <Button
              variant="outlined"
              startIcon={<Clear />}
              onClick={handleClearDateRange}
              size="small"
            >
              Clear Filter
            </Button>
          )}

          <Button
            variant="contained"
            startIcon={<FileDownload />}
            onClick={handleExportToExcel}
            size="small"
            disabled={filteredChambers.length === 0}
          >
            Export Excel
          </Button>

          {/* Refresh Button */}
          <Button
            variant="outlined"
            startIcon={<Refresh />}
            onClick={handleRefresh}
            size="small"
          >
            Refresh
          </Button>

          {/* Search Bar */}
          <SearchBar
            placeholder="Search by chamber name..."
            searchInputText={searchInputText}
            onChangeOfSearchInput={onChangeOfSearchInput}
            onClearSearchInput={onClearSearchInput}
          />
        </Box>
      </Card>

      {filteredChambers.length === 0 ? (
        <EmptyCard message={emptyStateMessage} />
      ) : (
        <>
          <RunHoursCharts chambers={filteredChambers} charts={data?.charts} all={!searchInputText} />
          <RunHoursTable rows={filteredChambers} summary={summary} ts2={ts2} />
        </>
      )}
    </Box>
  );
};

const hoursText = (v) => `${Number(v || 0).toLocaleString("en-IN", { maximumFractionDigits: 1 })} h`;

// Simple KPI Card Component
const KPICard = ({ title, value, icon, color, subtitle }) => {
  return (
    <Card
      sx={{
        "background": `linear-gradient(135deg, ${color}15 0%, ${color}25 100%)`,
        "border": `1px solid ${color}30`,
        "height": "100%",
        "transition": "transform 0.2s ease-in-out",
        "&:hover": {
          transform: "translateY(-2px)",
          boxShadow: `0 4px 15px ${color}20`,
        },
      }}
    >
      <CardContent>
        <Box
          sx={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
          }}
        >
          <Box sx={{ flex: 1 }}>
            <Typography variant="body2" color="text.secondary" gutterBottom>
              {title}
            </Typography>
            <Typography
              variant="h5"
              sx={{ fontWeight: "bold", color: color, mb: 0.5 }}
            >
              {value}
            </Typography>
            {subtitle && (
              <Typography variant="caption" color="text.secondary">
                {subtitle}
              </Typography>
            )}
          </Box>
          <Avatar
            sx={{
              bgcolor: `${color}20`,
              color: color,
              width: 48,
              height: 48,
            }}
          >
            {icon}
          </Avatar>
        </Box>
      </CardContent>
    </Card>
  );
};

export default ChamberRunHours;

const CSV_URL = "https://docs.google.com/spreadsheets/d/e/2PACX-1vRcG4vwMfzcXx-L1BubkjtLJbJZUcygBLJd_TNseTX-M0s9oK522gWuLf3_flyydwb6ySFgnlUozBSG/pub?output=csv";

const state = {
  allData: [],
  filteredData: [],
  months: [],
  regions: [],
  categories: [],
  subcategoriesByCategory: new Map(),
  filters: {
    from: null,
    to: null,
    regions: [],
    category: "",
    subcategory: "",
    grain: "monthly"
  },
  crossFilterRegion: null,
  breakdownMode: "category",
  breakdownCategory: ""
};

const els = {
  dashboard: document.getElementById("dashboard"),
  statusPanel: document.getElementById("statusPanel"),
  statusTitle: document.getElementById("statusTitle"),
  statusMessage: document.getElementById("statusMessage"),
  coverageText: document.getElementById("coverageText"),
  fromMonthSelect: document.getElementById("fromMonthSelect"),
  toMonthSelect: document.getElementById("toMonthSelect"),
  regionSelect: document.getElementById("regionSelect"),
  categorySelect: document.getElementById("categorySelect"),
  subcategorySelect: document.getElementById("subcategorySelect"),
  activeFilters: document.getElementById("activeFilters"),
  totalIncidentsKpi: document.getElementById("totalIncidentsKpi"),
  topRegionKpi: document.getElementById("topRegionKpi"),
  topCategoryKpi: document.getElementById("topCategoryKpi"),
  regionCrossFilterPill: document.getElementById("regionCrossFilterPill"),
  breakdownTitle: document.getElementById("breakdownTitle"),
  breakdownBackBtn: document.getElementById("breakdownBackBtn"),
  resetFiltersBtn: document.getElementById("resetFiltersBtn"),
  timeGrainToggle: document.getElementById("timeGrainToggle")
};

const plotLayoutBase = {
  paper_bgcolor: "#ffffff",
  plot_bgcolor: "#ffffff",
  margin: { l: 72, r: 24, t: 18, b: 56 },
  font: { family: "Inter, system-ui, sans-serif", color: "#122033" },
  hoverlabel: { bgcolor: "#122033", bordercolor: "#122033", font: { color: "#ffffff" } }
};

init();

async function init() {
  bindEvents();

  try {
    setStatus("loading", "Loading dashboard data", "Fetching and reshaping monthly NSW crime records in your browser.");
    const rows = await fetchCsvRows(CSV_URL);
    const longData = transformWideRows(rows);

    if (!longData.length) {
      throw new Error("No valid rows were returned from the CSV source.");
    }

    hydrateState(longData);
    populateControls();
    applyFiltersAndRender();
    setStatus("ready");
  } catch (error) {
    console.error(error);
    setStatus("error", "Unable to load dashboard data", error.message || "The published CSV could not be loaded.");
  }
}

function bindEvents() {
  els.fromMonthSelect.addEventListener("change", (event) => onDateRangeChange(event));
  els.toMonthSelect.addEventListener("change", (event) => onDateRangeChange(event));
  els.regionSelect.addEventListener("change", () => {
    state.filters.regions = getSelectedOptions(els.regionSelect);
    applyFiltersAndRender();
  });
  els.categorySelect.addEventListener("change", () => {
    state.filters.category = els.categorySelect.value;
    state.filters.subcategory = "";
    state.breakdownMode = "category";
    state.breakdownCategory = "";
    populateSubcategorySelect();
    applyFiltersAndRender();
  });
  els.subcategorySelect.addEventListener("change", () => {
    state.filters.subcategory = els.subcategorySelect.value;
    applyFiltersAndRender();
  });
  els.resetFiltersBtn.addEventListener("click", resetFilters);
  els.breakdownBackBtn.addEventListener("click", () => {
    state.breakdownMode = "category";
    state.breakdownCategory = "";
    applyFiltersAndRender();
  });
  els.timeGrainToggle.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-grain]");
    if (!button) {
      return;
    }
    state.filters.grain = button.dataset.grain;
    updateGrainButtons();
    renderTrendChart(state.filteredData);
  });
  window.addEventListener("resize", debounce(resizeCharts, 120));
}

async function fetchCsvRows(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`CSV request failed with status ${response.status}.`);
  }

  const csvText = await response.text();
  const parsed = Papa.parse(csvText, {
    header: true,
    skipEmptyLines: true,
    transformHeader: (header) => header.trim()
  });

  if (parsed.errors?.length && !parsed.data?.length) {
    throw new Error("CSV parsing failed.");
  }

  return parsed.data || [];
}

function transformWideRows(rows) {
  if (!rows.length) {
    return [];
  }

  const headers = Object.keys(rows[0]);
  const monthHeaders = headers.filter((header) => parseMonthHeader(header));
  const regionKey = headers.find((header) => /statistical area|^sa4$/i.test(header)) || headers[0];
  const categoryKey = headers.find((header) => /offence category/i.test(header)) || headers[1];
  const subcategoryKey = headers.find((header) => /subcategory/i.test(header)) || headers[2];
  const longRows = [];

  rows.forEach((row) => {
    const region = sanitizeText(row[regionKey]);
    const category = sanitizeText(row[categoryKey]);
    const subcategory = sanitizeText(row[subcategoryKey]);

    if (!region || !category || !subcategory) {
      return;
    }

    monthHeaders.forEach((monthHeader) => {
      const date = parseMonthHeader(monthHeader);
      if (!date) {
        return;
      }

      const incidentCount = parseInteger(row[monthHeader]);
      longRows.push({
        region,
        category,
        subcategory,
        date,
        incidentCount
      });
    });
  });

  return longRows;
}

function hydrateState(longData) {
  state.allData = longData;

  const monthMap = new Map();
  const regions = new Set();
  const categories = new Set();
  const subcategoryMap = new Map();

  longData.forEach((row) => {
    const monthKey = toMonthKey(row.date);
    monthMap.set(monthKey, row.date);
    regions.add(row.region);
    categories.add(row.category);

    if (!subcategoryMap.has(row.category)) {
      subcategoryMap.set(row.category, new Set());
    }
    subcategoryMap.get(row.category).add(row.subcategory);
  });

  state.months = Array.from(monthMap.values()).sort((a, b) => a - b);
  state.regions = Array.from(regions).sort((a, b) => a.localeCompare(b));
  state.categories = Array.from(categories).sort((a, b) => a.localeCompare(b));
  state.subcategoriesByCategory = new Map(
    Array.from(subcategoryMap.entries()).map(([category, set]) => [category, Array.from(set).sort((a, b) => a.localeCompare(b))])
  );

  state.filters.from = toMonthKey(state.months[0]);
  state.filters.to = toMonthKey(state.months[state.months.length - 1]);

  els.coverageText.textContent = `${formatMonthYear(state.months[0])} to ${formatMonthYear(state.months[state.months.length - 1])}`;
}

function populateControls() {
  fillMonthSelect(els.fromMonthSelect, state.months, state.filters.from);
  fillMonthSelect(els.toMonthSelect, state.months, state.filters.to);

  els.regionSelect.innerHTML = state.regions
    .map((region) => `<option value="${escapeHtml(region)}">${escapeHtml(region)}</option>`)
    .join("");

  els.categorySelect.innerHTML = [
    '<option value="">All categories</option>',
    ...state.categories.map((category) => `<option value="${escapeHtml(category)}">${escapeHtml(category)}</option>`)
  ].join("");

  populateSubcategorySelect();
  updateGrainButtons();
}

function populateSubcategorySelect() {
  const category = state.filters.category;
  const subcategories = category ? state.subcategoriesByCategory.get(category) || [] : [];
  els.subcategorySelect.innerHTML = ['<option value="">All subcategories</option>']
    .concat(subcategories.map((item) => `<option value="${escapeHtml(item)}">${escapeHtml(item)}</option>`))
    .join("");
  els.subcategorySelect.disabled = !category;
  els.subcategorySelect.value = state.filters.subcategory;
}

function fillMonthSelect(select, months, selectedKey) {
  select.innerHTML = months
    .map((date) => {
      const key = toMonthKey(date);
      const selected = key === selectedKey ? " selected" : "";
      return `<option value="${key}"${selected}>${formatMonthYear(date)}</option>`;
    })
    .join("");
}

function onDateRangeChange(event) {
  const from = els.fromMonthSelect.value;
  const to = els.toMonthSelect.value;

  if (from > to) {
    if (event?.target === els.fromMonthSelect) {
      els.toMonthSelect.value = from;
    } else {
      els.fromMonthSelect.value = to;
    }
  }

  state.filters.from = els.fromMonthSelect.value;
  state.filters.to = els.toMonthSelect.value;
  applyFiltersAndRender();
}

function resetFilters() {
  state.filters.from = toMonthKey(state.months[0]);
  state.filters.to = toMonthKey(state.months[state.months.length - 1]);
  state.filters.regions = [];
  state.filters.category = "";
  state.filters.subcategory = "";
  state.filters.grain = "monthly";
  state.crossFilterRegion = null;
  state.breakdownMode = "category";
  state.breakdownCategory = "";

  els.fromMonthSelect.value = state.filters.from;
  els.toMonthSelect.value = state.filters.to;
  Array.from(els.regionSelect.options).forEach((option) => {
    option.selected = false;
  });
  els.categorySelect.value = "";
  populateSubcategorySelect();
  updateGrainButtons();
  applyFiltersAndRender();
}

function applyFiltersAndRender() {
  const fromDate = monthKeyToDate(state.filters.from);
  const toDate = monthKeyToDate(state.filters.to);
  const selectedRegions = new Set(state.filters.regions);
  const crossRegion = state.crossFilterRegion;

  state.filteredData = state.allData.filter((row) => {
    const matchesDate = row.date >= fromDate && row.date <= toDate;
    const matchesRegionFilter = !selectedRegions.size || selectedRegions.has(row.region);
    const matchesCrossFilter = !crossRegion || row.region === crossRegion;
    const matchesCategory = !state.filters.category || row.category === state.filters.category;
    const matchesSubcategory = !state.filters.subcategory || row.subcategory === state.filters.subcategory;

    return matchesDate && matchesRegionFilter && matchesCrossFilter && matchesCategory && matchesSubcategory;
  });

  renderActiveFilters();
  renderKpis(state.filteredData);
  renderRegionChart();
  renderTrendChart(state.filteredData);
  renderBreakdownChart();
}

function renderActiveFilters() {
  const chips = [];

  chips.push(`Period: ${formatMonthYear(monthKeyToDate(state.filters.from))} to ${formatMonthYear(monthKeyToDate(state.filters.to))}`);
  if (state.filters.regions.length) {
    chips.push(`Selected SA4: ${state.filters.regions.join(", ")}`);
  }
  if (state.crossFilterRegion) {
    chips.push(`Cross-filter region: ${state.crossFilterRegion}`);
  }
  if (state.filters.category) {
    chips.push(`Category: ${state.filters.category}`);
  }
  if (state.filters.subcategory) {
    chips.push(`Subcategory: ${state.filters.subcategory}`);
  }
  chips.push(`Trend grain: ${state.filters.grain}`);

  els.activeFilters.innerHTML = chips.map((chip) => `<span class="filter-chip">${escapeHtml(chip)}</span>`).join("");
  els.regionCrossFilterPill.textContent = state.crossFilterRegion || "All regions";
}

function renderKpis(data) {
  const totalIncidents = data.reduce((sum, row) => sum + row.incidentCount, 0);
  const regionTotals = aggregateBy(data, (row) => row.region);
  const categoryTotals = aggregateBy(data, (row) => row.category);
  const topRegion = topEntry(regionTotals);
  const topCategory = topEntry(categoryTotals);

  els.totalIncidentsKpi.textContent = formatNumber(totalIncidents);
  els.topRegionKpi.textContent = topRegion ? `${topRegion.key} (${formatNumber(topRegion.value)})` : "-";
  els.topCategoryKpi.textContent = topCategory ? `${topCategory.key} (${formatNumber(topCategory.value)})` : "-";
}

function renderRegionChart() {
  const baseFiltered = filterWithoutCrossRegion();
  const totalsMap = aggregateBy(baseFiltered, (row) => row.region);
  const rows = Array.from(totalsMap.entries())
    .map(([region, total]) => ({ region, total }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 15);

  const hoverText = rows.map(({ region }) => {
    const topOffences = topEntries(
      aggregateBy(
        baseFiltered.filter((row) => row.region === region),
        (row) => row.category
      ),
      3
    )
      .map((item) => `${item.key} (${formatNumber(item.value)})`)
      .join("<br>");
    return `Top offences:<br>${topOffences || "No incident data"}`;
  });

  const trace = {
    type: "bar",
    orientation: "h",
    x: rows.map((row) => row.total).reverse(),
    y: rows.map((row) => row.region).reverse(),
    marker: {
      color: rows.map((row) => (row.region === state.crossFilterRegion ? "#122033" : "#2f6fed")).reverse(),
      line: { color: "rgba(18, 32, 51, 0.12)", width: 1 }
    },
    customdata: hoverText.reverse(),
    hovertemplate: "%{y}<br>Total incidents: %{x:,}<br>%{customdata}<extra></extra>"
  };

  Plotly.react("regionBarChart", rows.length ? [trace] : [], {
    ...plotLayoutBase,
    margin: { l: 150, r: 24, t: 18, b: 48 },
    annotations: !rows.length ? [emptyChartAnnotation("No regions match the current filter selection.")] : [],
    xaxis: { title: "Incidents", gridcolor: "rgba(96,112,134,0.12)", zeroline: false },
    yaxis: { automargin: true }
  }, { responsive: true, displayModeBar: false });

  const chartEl = document.getElementById("regionBarChart");
  chartEl.removeAllListeners?.("plotly_click");
  chartEl.on("plotly_click", (event) => {
    const region = event.points?.[0]?.y;
    if (!region) {
      return;
    }
    state.crossFilterRegion = state.crossFilterRegion === region ? null : region;
    applyFiltersAndRender();
  });
}

function renderTrendChart(data) {
  const bucketMap = new Map();

  data.forEach((row) => {
    const key = state.filters.grain === "yearly" ? String(row.date.getFullYear()) : toMonthKey(row.date);
    const current = bucketMap.get(key) || 0;
    bucketMap.set(key, current + row.incidentCount);
  });

  const sortedKeys = Array.from(bucketMap.keys()).sort();
  const x = sortedKeys.map((key) => (state.filters.grain === "yearly" ? key : monthKeyToDate(key)));
  const y = sortedKeys.map((key) => bucketMap.get(key));
  const hoverTemplate = state.filters.grain === "yearly"
    ? "Year %{x}<br>Incidents: %{y:,}<extra></extra>"
    : "%{x|%b %Y}<br>Incidents: %{y:,}<extra></extra>";

  Plotly.react("trendLineChart", [{
    type: "scatter",
    mode: "lines+markers",
    x,
    y,
    line: { color: "#2f6fed", width: 3, shape: "spline", smoothing: 0.65 },
    marker: { size: 6, color: "#122033" },
    hovertemplate: hoverTemplate
  }], {
    ...plotLayoutBase,
    annotations: !sortedKeys.length ? [emptyChartAnnotation("No incidents found for the current filter selection.")] : [],
    xaxis: {
      title: state.filters.grain === "yearly" ? "Year" : "Month",
      type: state.filters.grain === "yearly" ? "category" : "date",
      gridcolor: "rgba(96,112,134,0.12)"
    },
    yaxis: { title: "Incidents", gridcolor: "rgba(96,112,134,0.12)", zeroline: false }
  }, { responsive: true, displayModeBar: false });
}

function renderBreakdownChart() {
  const data = state.filteredData;

  if (state.breakdownMode === "subcategory" && !state.breakdownCategory) {
    state.breakdownMode = "category";
  }

  const aggregateField = state.breakdownMode === "category" ? "category" : "subcategory";
  const workingData = state.breakdownMode === "subcategory"
    ? data.filter((row) => row.category === state.breakdownCategory)
    : data;
  const totals = aggregateBy(workingData, (row) => row[aggregateField]);
  const rows = Array.from(totals.entries()).sort((a, b) => b[1] - a[1]);
  const labels = rows.map(([label]) => label);
  const values = rows.map(([, value]) => value);

  els.breakdownTitle.textContent = state.breakdownMode === "category"
    ? "Categories by total incidents"
    : `${state.breakdownCategory} subcategories`;
  els.breakdownBackBtn.classList.toggle("hidden", state.breakdownMode === "category");

  const traces = labels.length ? [{
    type: "treemap",
    labels,
    values,
    parents: labels.map(() => ""),
    marker: {
      colors: values,
      colorscale: [[0, "#dbe7ff"], [1, "#2f6fed"]]
    },
    textinfo: "label+value",
    hovertemplate: "%{label}<br>Incidents: %{value:,}<extra></extra>"
  }] : [];

  Plotly.react("offenceBreakdownChart", traces, {
    ...plotLayoutBase,
    annotations: !labels.length ? [emptyChartAnnotation("No offence breakdown is available for the current filter selection.")] : [],
    margin: { l: 12, r: 12, t: 18, b: 12 }
  }, { responsive: true, displayModeBar: false });

  const chartEl = document.getElementById("offenceBreakdownChart");
  chartEl.removeAllListeners?.("plotly_click");
  chartEl.on("plotly_click", (event) => {
    if (state.breakdownMode !== "category") {
      return;
    }

    const category = event.points?.[0]?.label;
    if (!category) {
      return;
    }

    state.breakdownMode = "subcategory";
    state.breakdownCategory = category;
    renderBreakdownChart();
  });
}

function filterWithoutCrossRegion() {
  const fromDate = monthKeyToDate(state.filters.from);
  const toDate = monthKeyToDate(state.filters.to);
  const selectedRegions = new Set(state.filters.regions);

  return state.allData.filter((row) => {
    const matchesDate = row.date >= fromDate && row.date <= toDate;
    const matchesRegionFilter = !selectedRegions.size || selectedRegions.has(row.region);
    const matchesCategory = !state.filters.category || row.category === state.filters.category;
    const matchesSubcategory = !state.filters.subcategory || row.subcategory === state.filters.subcategory;

    return matchesDate && matchesRegionFilter && matchesCategory && matchesSubcategory;
  });
}

function aggregateBy(rows, keyFn) {
  return rows.reduce((map, row) => {
    const key = keyFn(row);
    map.set(key, (map.get(key) || 0) + row.incidentCount);
    return map;
  }, new Map());
}

function topEntry(map) {
  let result = null;
  map.forEach((value, key) => {
    if (!result || value > result.value) {
      result = { key, value };
    }
  });
  return result;
}

function topEntries(map, limit) {
  return Array.from(map.entries())
    .map(([key, value]) => ({ key, value }))
    .sort((a, b) => b.value - a.value)
    .slice(0, limit);
}

function getSelectedOptions(select) {
  return Array.from(select.selectedOptions).map((option) => option.value);
}

function updateGrainButtons() {
  els.timeGrainToggle.querySelectorAll("button[data-grain]").forEach((button) => {
    button.classList.toggle("active", button.dataset.grain === state.filters.grain);
  });
}

function setStatus(kind, title = "", message = "") {
  if (kind === "ready") {
    els.statusPanel.classList.add("hidden");
    els.dashboard.classList.remove("hidden");
    return;
  }

  els.dashboard.classList.add("hidden");
  els.statusPanel.classList.remove("hidden", "error", "loading");
  els.statusPanel.classList.add(kind);
  els.statusTitle.textContent = title;
  els.statusMessage.textContent = message;
}

function resizeCharts() {
  ["regionBarChart", "trendLineChart", "offenceBreakdownChart"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) {
      Plotly.Plots.resize(el);
    }
  });
}

function emptyChartAnnotation(text) {
  return {
    x: 0.5,
    y: 0.5,
    xref: "paper",
    yref: "paper",
    text,
    showarrow: false,
    font: { size: 14, color: "#607086" },
    align: "center"
  };
}

function parseMonthHeader(header) {
  const match = String(header || "").trim().match(/^([A-Za-z]{3})\s+(\d{4})$/);
  if (!match) {
    return null;
  }

  const monthIndex = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].indexOf(match[1]);
  if (monthIndex < 0) {
    return null;
  }

  return new Date(Number(match[2]), monthIndex, 1);
}

function sanitizeText(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function parseInteger(value) {
  const cleaned = String(value ?? "").replace(/,/g, "").trim();
  const parsed = Number.parseInt(cleaned || "0", 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

function toMonthKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function monthKeyToDate(key) {
  const [year, month] = key.split("-").map(Number);
  return new Date(year, month - 1, 1);
}

function formatMonthYear(date) {
  return new Intl.DateTimeFormat("en-AU", { month: "short", year: "numeric" }).format(date);
}

function formatNumber(value) {
  return new Intl.NumberFormat("en-AU").format(value || 0);
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function debounce(fn, wait) {
  let timeoutId;
  return (...args) => {
    window.clearTimeout(timeoutId);
    timeoutId = window.setTimeout(() => fn(...args), wait);
  };
}

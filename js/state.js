const minimap = document.getElementById("minimap");
const mctx = minimap.getContext("2d");
const canvas = document.getElementById("road");
const ctx = canvas.getContext("2d");

const ROAD_LENGTH = 10000;
const MIN_VIEW_SPAN = 250;
const MAX_VIEW_SPAN = 1500;
const EXITS = [
  { position: 1800, label: "EXIT 1.8 km" },
  { position: 4100, label: "EXIT 4.1 km" },
  { position: 6500, label: "EXIT 6.5 km" },
  { position: 8800, label: "EXIT 8.8 km" }
];
const ON_RAMPS = [
  { position: 2250, label: "ON-RAMP 2.25 km" },
  { position: 4550, label: "ON-RAMP 4.55 km" },
  { position: 6950, label: "ON-RAMP 6.95 km" },
  { position: 9150, label: "ON-RAMP 9.15 km" }
];
const DT = 1 / 60;
const CAR_DRAW_SCALE = 1.45;
const RAMP_LENGTH = 85;
const RUBBERNECK_RADIUS = 75;
const PREFILL_COUNT = 260;
const MAX_TRUCK_LENGTH = 18;

const COLORS = {
  normal: "#5da9ff",
  middleCamper: "#f5a623",
  flusher: "#ff4d4f",
  distracted: "#b37feb",
  lateExiter: "#36cfc9",
  straddler: "#fadb14",
  truck: "#cbd5e1",
  emergency: "#7dd3fc"
};

const ui = {
  spawnRate: document.getElementById("spawnRate"),
  lookAhead: document.getElementById("lookAhead"),
  trucks: document.getElementById("trucks"),
  campers: document.getElementById("campers"),
  flushers: document.getElementById("flushers"),
  brakers: document.getElementById("brakers"),
  exiters: document.getElementById("exiters"),
  straddlers: document.getElementById("straddlers"),
  stats: document.getElementById("stats"),
  flowStats: document.getElementById("flowStats"),
  tripStats: document.getElementById("tripStats"),
  followInfo: document.getElementById("followInfo"),
  cameraInfo: document.getElementById("cameraInfo"),
  placementStatus: document.getElementById("placementStatus"),
  idealTrafficBtn: document.getElementById("idealTrafficBtn"),
  idealTrafficInfo: document.getElementById("idealTrafficInfo"),
  heatmapBtn: document.getElementById("heatmapBtn"),
  legendRow: document.getElementById("legendRow"),
  inspector: document.getElementById("inspector"),
  routeSettings: document.getElementById("routeSettings"),
  routesPanel: document.getElementById("routesPanel"),
  applyRoutesBtn: document.getElementById("applyRoutesBtn"),
  routeStatus: document.getElementById("routeStatus"),
  inspDestination: document.getElementById("inspDestination"),
  inspTitle: document.getElementById("inspTitle"),
  inspArchetype: document.getElementById("inspArchetype"),
  inspCruise: document.getElementById("inspCruise"),
  inspCruiseVal: document.getElementById("inspCruiseVal"),
  inspSpeed: document.getElementById("inspSpeed"),
  inspSpeedVal: document.getElementById("inspSpeedVal"),
  inspHeadway: document.getElementById("inspHeadway"),
  inspHeadwayVal: document.getElementById("inspHeadwayVal"),
  inspCourtesy: document.getElementById("inspCourtesy"),
  inspCourtesyVal: document.getElementById("inspCourtesyVal"),
  inspPrefLane: document.getElementById("inspPrefLane"),
  inspPrefLaneVal: document.getElementById("inspPrefLaneVal"),
  inspLane: document.getElementById("inspLane"),
  inspLaneVal: document.getElementById("inspLaneVal"),
  inspAvgSpeed: document.getElementById("inspAvgSpeed"),
  inspMaxSpeed: document.getElementById("inspMaxSpeed"),
  inspTripTime: document.getElementById("inspTripTime"),
  inspStoppedTime: document.getElementById("inspStoppedTime"),
  inspCloseBtn: document.getElementById("inspCloseBtn"),
  vehicleActionsBtn: document.getElementById("vehicleActionsBtn"),
  vehicleMenu: document.getElementById("vehicleMenu"),
  vehicleMenuTitle: document.getElementById("vehicleMenuTitle"),
  vehicleMenuActions: document.getElementById("vehicleMenuActions"),
  roadMenuActions: document.getElementById("roadMenuActions"),
  menuAddEntryBtn: document.getElementById("menuAddEntryBtn"),
  menuAddExitBtn: document.getElementById("menuAddExitBtn"),
  menuPlaceWreckBtn: document.getElementById("menuPlaceWreckBtn"),
  menuPlaceObstructionBtn: document.getElementById("menuPlaceObstructionBtn"),
  menuDrawClosureBtn: document.getElementById("menuDrawClosureBtn"),
  menuRemoveHazardBtn: document.getElementById("menuRemoveHazardBtn"),
  menuClearHazardsBtn: document.getElementById("menuClearHazardsBtn"),
  menuFollowBtn: document.getElementById("menuFollowBtn"),
  menuBrakeBtn: document.getElementById("menuBrakeBtn"),
  menuCrashBtn: document.getElementById("menuCrashBtn"),
  menuDeleteBtn: document.getElementById("menuDeleteBtn")
};

function bindSlider(input, labelId, suffix) {
  const label = document.getElementById(labelId);
  const sync = () => { label.textContent = input.value + suffix; };
  input.addEventListener("input", sync);
  sync();
}
bindSlider(ui.spawnRate, "spawnVal", "/s");
bindSlider(ui.lookAhead, "lookAheadVal", " m");
bindSlider(ui.trucks, "truckVal", "%");
bindSlider(ui.campers, "camperVal", "%");
bindSlider(ui.flushers, "flusherVal", "%");
bindSlider(ui.brakers, "brakeVal", "%");
bindSlider(ui.exiters, "exitVal", "%");
bindSlider(ui.straddlers, "straddleVal", "%");

let paused = false;
let heatmapMode = false;
let cameraS = 0;
let viewSpan = 550;
let selectedId = null;
let followCamera = false;

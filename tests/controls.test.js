const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");

function controls() {
  const elements = new Map();
  const document = {
    activeElement: null,
    listeners: {},
    addEventListener(type, handler) { this.listeners[type] = handler; },
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, new Element(id));
      return elements.get(id);
    }
  };
  class Element {
    constructor(id) {
      this.id = id;
      this.listeners = {};
      this.attributes = {};
      this.classList = { add() {}, remove() {}, toggle() {} };
      this.style = {};
      this.value = "550";
      this.hidden = id === "vehicleMenu" || id === "roadMenuActions";
      this.disabled = false;
    }
    addEventListener(type, handler) { this.listeners[type] = handler; }
    emit(type, properties = {}) {
      const event = { target: this, preventDefault() { this.defaultPrevented = true; }, ...properties };
      this.listeners[type](event);
      return event;
    }
    focus() { document.activeElement = this; }
    setAttribute(name, value) { this.attributes[name] = value; }
    setPointerCapture() {}
    scrollIntoView() { this.scrolled = true; }
    closest() { return null; }
    contains(target) { return target === this; }
    getBoundingClientRect() { return { left: 0, top: 0, bottom: 280, width: 550, height: 280 }; }
    querySelectorAll() {
      return ["menuFollowBtn", "menuBrakeBtn", "menuCrashBtn", "menuDeleteBtn"]
        .map((id) => document.getElementById(id)).filter((item) => !item.disabled);
    }
    querySelector(selector) {
      return document.getElementById(selector === "summary" ? `${this.id}Summary` : "roadPolice");
    }
  }
  const ui = new Proxy({}, { get: (_, id) => document.getElementById(id) });
  const window = { innerWidth: 1000, innerHeight: 800, devicePixelRatio: 1, addEventListener() {} };
  const car = {
    id: 1, position: 150, lane: 2, footprint: 6.5, speed: 10, cruiseSpeed: 20,
    length: 4.5, archetype: "normal", headway: 1, courtesy: 50, preferredLane: 2,
    crashed: false, trip: { averageSpeed: null, maxSpeed: 10, time: 0, stoppedTime: 0 },
    toggleWreck() { this.crashed = !this.crashed; return this.crashed; }
  };
  const simulation = {
    entrySettings: [{ averageSpeed: 100, maxSpeed: 150 }, { rate: 0.125, averageSpeed: 72, maxSpeed: 100 }],
    exitSettings: [{ averageSpeed: 42, maxSpeed: 80 }],
    destinationWeights: [10, 90], entryAccums: [0],
    vehicles: [car], hazards: [], crashCount: 0, idealTraffic: false,
    prefillHighway(count) { this.prefillCount = count; return count; },
    isHazardAreaOccupied(start, end, lane) {
      return this.vehicles.some((vehicle) => this.vehicleInHazardArea(vehicle, start, end, lane));
    },
    vehicleInHazardArea(vehicle, start, end, lane) {
      return Math.abs(vehicle.lane - lane) < 0.78 &&
        vehicle.position >= start - 5 && vehicle.position - vehicle.footprint <= end + 5;
    },
    addHazard(type, start, end, lane) {
      if (type === "closure") {
        this.vehicles = this.vehicles.filter((vehicle) =>
          !this.vehicleInHazardArea(vehicle, Math.min(start, end), Math.max(start, end), lane));
      } else if (this.isHazardAreaOccupied(Math.min(start, end), Math.max(start, end), lane)) return false;
      this.hazards.push({ id: this.hazards.length + 1, type, start: Math.min(start, end), end: Math.max(start, end), lane });
      return true;
    },
    resizeClosure(id, start, end) {
      const hazard = this.hazards.find((item) => item.id === id && item.type === "closure");
      if (!hazard) return false;
      this.vehicles = this.vehicles.filter((vehicle) =>
        !(start < hazard.start && this.vehicleInHazardArea(vehicle, start, hazard.start, hazard.lane)) &&
        !(end > hazard.end && this.vehicleInHazardArea(vehicle, hazard.end, end, hazard.lane)));
      hazard.start = start;
      hazard.end = end;
      return true;
    },
    hasClearanceAt(position, lane, gap) {
      return this.vehicles.every((vehicle) => Math.abs(vehicle.position - position) >= gap ||
        Math.abs(vehicle.lane - lane) >= 0.78);
    }
  };
  const Vehicle = {
    createEmergency(position, lane, type) {
      return { ...car, id: 2, position, lane, emergencyType: type, archetype: "emergency" };
    },
    createWreck(position, lane) {
      return { ...car, id: 2, position, lane, crashed: true };
    }
  };
  const context = vm.createContext({
    EXITS: [{ position: 1800, label: "EXIT 1.8 km" }],
    ON_RAMPS: [{ position: 2250, label: "ON-RAMP 2.25 km" }],
    document, window, ui, simulation, Vehicle, canvas: document.getElementById("road"),
    minimap: document.getElementById("minimap"), ctx: { setTransform() {} },
    mctx: { setTransform() {} }, ROAD_LENGTH: 10000, MIN_VIEW_SPAN: 250, MAX_VIEW_SPAN: 1500, PREFILL_COUNT: 260,
    RAMP_LENGTH: 85,
    cameraS: 0, viewSpan: 550, selectedId: null, followCamera: false,
    paused: false, heatmapMode: false,
    kmh: (speed) => speed / 3.6
  });
  const routeContext = vm.createContext({
    EXITS: context.EXITS, ON_RAMPS: context.ON_RAMPS, ROAD_LENGTH: 10000, RAMP_LENGTH: 85, ui
  });
  vm.runInContext(readFileSync(join(__dirname, "../js/simulation.js"), "utf8"), routeContext);
  simulation.addRoute = vm.runInContext("simulation.addRoute", routeContext);
  simulation.removeRoute = vm.runInContext("simulation.removeRoute", routeContext);
  vm.runInContext(readFileSync(join(__dirname, "../js/controls.js"), "utf8"), context);
  return { context, document, car, ui, simulation };
}

test("traffic settings validate atomically before updating entry rates and destinations", () => {
  const { document, ui, simulation } = controls();
  const values = { entry0Avg: 100, entry0Max: 150, entry1Avg: 50, entry1Max: 60,
    entry1Rate: 0.7, exit0Avg: 30, exit0Max: 40, destination0: -1, destination1: 50 };
  for (const [id, value] of Object.entries(values)) document.getElementById(id).value = String(value);
  ui.applyRoutesBtn.emit("click");
  assert.equal(simulation.entrySettings[1].rate, 0.125);
  assert.match(ui.routeStatus.textContent, /nonnegative/);
  document.getElementById("destination0").value = "40";
  document.getElementById("destination1").value = "60";
  ui.applyRoutesBtn.emit("click");
  assert.equal(simulation.entrySettings[1].rate, 0.7);
  assert.deepEqual(Array.from(simulation.destinationWeights), [40, 60]);
  document.getElementById("entry1Max").value = "20";
  ui.applyRoutesBtn.emit("click");
  assert.equal(simulation.entrySettings[1].maxSpeed, 60);
  assert.match(ui.routeStatus.textContent, /average no higher/);
});

test("road menu ramp creation reports invalid positions and preserves pending settings", () => {
  const { context, document, ui, simulation } = controls();
  document.getElementById("entry1Rate").value = "0.8";
  for (const position of [30, 84, 9916, 9970, 2250, 1800, 1810]) {
    context.cameraS = position;
    document.getElementById("road").emit("contextmenu", { clientX: 0, clientY: 100 });
    ui.menuAddEntryBtn.emit("click");
    assert.match(ui.routeStatus.textContent, /at least 85 m apart/);
    assert.equal(ui.placementStatus.textContent, ui.routeStatus.textContent);
    assert.equal(ui.vehicleMenu.hidden, true);
    assert.equal(document.getElementById("entry1Rate").value, "0.8");
    assert.equal(simulation.entrySettings[1].rate, 0.125);
  }
});

test("invalid pending settings prevent deleting or adding a ramp", () => {
  const { context, document, ui, simulation } = controls();
  document.getElementById("entry0Avg").value = "-1";
  context.cameraS = 5000;
  document.getElementById("road").emit("contextmenu", { clientX: 0, clientY: 100 });
  ui.menuAddExitBtn.emit("click");
  assert.match(ui.routeStatus.textContent, /Use speeds/);
  assert.equal(ui.placementStatus.textContent, ui.routeStatus.textContent);
  document.getElementById("deleteExit0").emit("click");
  assert.match(ui.routeStatus.textContent, /Use speeds/);
  assert.equal(simulation.exitSettings.length, 1);
});

test("road menu adds entries and exits at the clicked position and opens their settings", () => {
  for (const exiting of [false, true]) {
    const { context, document, ui, simulation } = controls();
    const values = { entry0Avg: 100, entry0Max: 150, entry1Avg: 50, entry1Max: 60,
      entry1Rate: 0.7, exit0Avg: 30, exit0Max: 40, destination0: 2, destination1: 1 };
    for (const [id, value] of Object.entries(values)) document.getElementById(id).value = String(value);
    context.cameraS = 4000;
    context.viewSpan = 1100;
    ui.routesPanel.open = false;
    document.getElementById("road").emit("contextmenu", { clientX: 123.4, clientY: 100 });
    assert.equal(ui.roadMenuActions.hidden, false);
    (exiting ? ui.menuAddExitBtn : ui.menuAddEntryBtn).emit("click");
    const routes = exiting ? context.EXITS : context.ON_RAMPS;
    assert.equal(routes[1].position, 4247);
    assert.equal(simulation.entrySettings[1].rate, 0.7);
    assert.equal(ui.vehicleMenu.hidden, true);
    assert.equal(ui.routesPanel.open, true);
    const panel = document.getElementById(exiting ? "exitPanel1" : "entryPanel2");
    assert.equal(panel.open, true);
    assert.equal(panel.scrolled, true);
    assert.equal(document.activeElement.id, `${panel.id}Summary`);
    assert.match(ui.placementStatus.textContent, /added at 4.247 km/);
  }
});

test("destination shares update from relative weights without requiring a total of 100", () => {
  const { document, ui, simulation } = controls();
  const values = { entry0Avg: 100, entry0Max: 150, entry1Avg: 50, entry1Max: 60,
    entry1Rate: 0.7, exit0Avg: 30, exit0Max: 40, destination0: 2, destination1: 1 };
  for (const [id, value] of Object.entries(values)) document.getElementById(id).value = String(value);
  document.getElementById("destination0").emit("input");
  assert.equal(document.getElementById("destinationShare0").textContent, "(66.7%)");
  assert.equal(document.getElementById("destinationShare1").textContent, "(33.3%)");
  assert.equal(document.getElementById("destination1").value, "1");
  ui.applyRoutesBtn.emit("click");
  assert.deepEqual(Array.from(simulation.destinationWeights), [2, 1]);
  document.getElementById("destination0").value = "0";
  document.getElementById("destination1").value = "0";
  ui.applyRoutesBtn.emit("click");
  assert.match(ui.routeStatus.textContent, /at least one positive/);
  assert.deepEqual(Array.from(simulation.destinationWeights), [2, 1]);
});

test("clicking a ramp or its label expands the section and focuses the corresponding accordion", () => {
  const { context, document, simulation, ui } = controls();
  ui.routesPanel.open = false;
  simulation.vehicles = [];
  const canvas = document.getElementById("road");
  context.cameraS = 1600;
  canvas.emit("click", { clientX: 210, clientY: 240 });
  const exit = document.getElementById("exitPanel0");
  assert.equal(exit.open, true);
  assert.equal(ui.routesPanel.open, true);
  assert.equal(exit.scrolled, true);
  assert.equal(document.activeElement.id, "exitPanel0Summary");
  context.cameraS = 2050;
  canvas.emit("click", { clientX: 180, clientY: 240 });
  assert.equal(document.getElementById("entryPanel1").open, true);
  document.getElementById("entryPanel1").open = false;
  canvas.emit("click", { clientX: 80, clientY: 268 });
  assert.equal(document.getElementById("entryPanel1").open, true);
  context.cameraS = 0;
  canvas.emit("click", { clientX: 5, clientY: 150 });
  assert.equal(document.getElementById("entryPanel0").open, true);
});

test("ordinary road clicks do not open entry or exit accordions", () => {
  const { context, document, simulation, ui } = controls();
  ui.routesPanel.open = false;
  simulation.vehicles = [];
  context.cameraS = 1600;
  document.getElementById("road").emit("click", { clientX: 240, clientY: 100 });
  assert.notEqual(document.getElementById("exitPanel0").open, true);
  assert.equal(ui.routesPanel.open, false);
});

test("opening or editing route settings moves the camera without following a car", () => {
  const { context, document } = controls();
  context.followCamera = true;
  const entry = document.getElementById("entryPanel1");
  entry.open = true;
  entry.emit("toggle");
  assert.equal(context.cameraS, 2250 - 275);
  assert.equal(context.followCamera, false);
  context.cameraS = 0;
  entry.emit("focusin", { target: document.getElementById("entry1Avg") });
  assert.equal(context.cameraS, 2250 - 275);
  const exit = document.getElementById("exitPanel0");
  exit.emit("input");
  assert.equal(context.cameraS, 1800 - 275);
  document.getElementById("entryPanel0").emit("input");
  assert.equal(context.cameraS, 0);
});

test("ramp hit testing follows the meter-based path at different zoom levels", () => {
  const { context, document, simulation } = controls();
  simulation.vehicles = [];
  const rect = { width: 550, height: 280 };
  for (const span of [250, 550, 1500]) {
    context.viewSpan = span;
    context.cameraS = 1800 - span / 2;
    const path = context.rampGeometry(1800, true, rect);
    const x = (path.startX + path.endX) / 2;
    const y = (path.startY + path.endY) / 2;
    assert.equal(context.openRouteAt(x, y, rect), true);
    assert.equal(document.getElementById("exitPanel0").open, true);
    assert.equal(context.openRouteAt(x, y - path.halfWidth - 1, rect), false);
  }
});
test("toolbar toggles update their labels even when an icon is clicked", () => {
  const { context, document, ui } = controls();
  const pause = document.getElementById("toggleBtn");
  pause.emit("click", { target: {} });
  assert.equal(context.paused, true);
  assert.equal(pause.title, "Resume simulation");
  assert.equal(pause.attributes["aria-label"], "Resume simulation");
  pause.emit("click", { target: {} });
  assert.equal(context.paused, false);
  assert.equal(pause.title, "Pause simulation");

  ui.heatmapBtn.emit("click", { target: {} });
  assert.equal(context.heatmapMode, true);
  assert.match(ui.heatmapBtn.attributes["aria-label"], /speed heatmap/);
  ui.heatmapBtn.emit("click", { target: {} });
  assert.equal(context.heatmapMode, false);
  assert.match(ui.heatmapBtn.attributes["aria-label"], /archetype/);
});

test("ideal traffic toggle refills once and preserves the driver mix settings", () => {
  const { context, ui, simulation } = controls();
  ui.flushers.value = "8";
  context.selectedId = 1;
  ui.idealTrafficBtn.emit("click");
  assert.equal(simulation.idealTraffic, true);
  assert.equal(simulation.prefillCount, 260);
  assert.equal(context.selectedId, null);
  assert.equal(ui.idealTrafficBtn.attributes["aria-pressed"], "true");
  assert.equal(ui.flushers.disabled, true);
  assert.equal(ui.trucks.disabled, false);
  assert.equal(ui.idealTrafficInfo.hidden, false);
  assert.match(ui.placementStatus.textContent, /260 cars added/);
  simulation.prefillCount = null;
  ui.idealTrafficBtn.emit("click");
  assert.equal(simulation.idealTraffic, false);
  assert.equal(simulation.prefillCount, null);
  assert.equal(ui.idealTrafficBtn.attributes["aria-pressed"], "false");
  assert.equal(ui.flushers.disabled, false);
  assert.equal(ui.trucks.disabled, false);
  assert.equal(ui.flushers.value, "8");
  assert.equal(ui.idealTrafficInfo.hidden, true);
});

test("the inspector edits courtesy and requests preferred lanes without forcing a merge", () => {
  const { context, ui, car } = controls();
  context.selectedId = car.id;
  context.syncInspector();
  assert.equal(ui.inspCourtesy.value, "50");
  assert.equal(ui.inspCourtesyVal.textContent, "50%");
  car.courtesyRequest = { accepted: true };
  ui.inspCourtesy.value = "0";
  ui.inspCourtesy.emit("input");
  assert.equal(car.courtesy, 0);
  assert.equal(car.courtesyRequest, null);
  assert.equal(ui.inspCourtesyVal.textContent, "0%");
  car.targetLane = 2;
  ui.inspPrefLane.value = "0";
  ui.inspPrefLane.emit("input");
  assert.equal(car.preferredLane, 0);
  assert.equal(car.targetLane, 2);
});

test("the inspector accepts low cruise speeds and zero for every vehicle type", () => {
  const { context, car, ui } = controls();
  context.selectedId = car.id;
  for (const archetype of ["normal", "middleCamper", "flusher", "distracted", "lateExiter", "straddler", "truck", "emergency"]) {
    car.archetype = archetype;
    for (const speed of [1, 0]) {
      ui.inspCruise.value = String(speed);
      ui.inspCruise.emit("input");
      assert.equal(car.cruiseSpeed, speed / 3.6);
      assert.equal(car.speed, 10);
      vm.runInContext("syncInspector()", context);
      assert.equal(ui.inspCruise.value, String(speed));
      assert.equal(ui.inspCruiseVal.textContent, `${speed} km/h`);
    }
  }
});

test("right-click vehicle actions target the clicked vehicle and dismiss safely", () => {
  const { context, document, car, ui, simulation } = controls();
  const event = document.getElementById("road").emit("contextmenu", {
    clientX: 147, clientY: 36 + 178 / 6
  });
  assert.equal(event.defaultPrevented, true);
  assert.equal(context.selectedId, car.id);
  assert.equal(context.followCamera, false);
  assert.equal(ui.vehicleMenu.hidden, false);
  assert.equal(document.activeElement, ui.menuFollowBtn);

  ui.menuBrakeBtn.emit("click");
  assert.equal(car.brakeTapTimer, 1.4);
  assert.equal(ui.vehicleMenu.hidden, true);

  ui.vehicleActionsBtn.emit("click");
  ui.menuCrashBtn.emit("click");
  assert.equal(car.crashed, true);
  assert.equal(simulation.crashCount, 1);
  ui.vehicleActionsBtn.emit("click");
  assert.equal(ui.menuBrakeBtn.disabled, true);
  assert.equal(ui.menuCrashBtn.textContent, "Clear wreck");
  ui.menuCrashBtn.emit("click");
  assert.equal(car.crashed, false);

  ui.vehicleActionsBtn.emit("click");
  document.listeners.keydown({ key: "Escape", preventDefault() {} });
  assert.equal(ui.vehicleMenu.hidden, true);
  assert.equal(document.activeElement, ui.vehicleActionsBtn);

  ui.vehicleActionsBtn.emit("click");
  ui.menuDeleteBtn.emit("click");
  assert.equal(simulation.vehicles.length, 0);
  assert.equal(context.selectedId, null);
});

test("a menu closes when its vehicle disappears and off-road right clicks are untouched", () => {
  const { context, document, ui, simulation } = controls();
  const road = document.getElementById("road");
  const empty = road.emit("contextmenu", { clientX: 500, clientY: 10 });
  assert.equal(empty.defaultPrevented, undefined);
  road.emit("contextmenu", { clientX: 147, clientY: 36 + 178 / 6 });
  simulation.vehicles = [];
  vm.runInContext("syncInspector()", context);
  assert.equal(ui.vehicleMenu.hidden, true);
});

test("the minimap window moves and resizes within highway and zoom limits", () => {
  const { context, document } = controls();
  const map = document.getElementById("minimap");
  function drag(from, to) {
    map.emit("pointerdown", { button: 0, pointerId: 1, clientX: from });
    map.emit("pointermove", { pointerId: 1, clientX: to });
    map.emit("pointerup", { pointerId: 1 });
  }
  drag(15, 70);
  assert.equal(context.cameraS, 1000);
  drag(55, 35);
  assert.equal(context.cameraS, 636.3636363636364);
  assert.equal(context.cameraS + context.viewSpan, 1550);
  drag((1550 / 10000) * 550, 550);
  assert.equal(context.viewSpan, 1500);
  drag(context.cameraS / 10000 * 550, 550);
  assert.equal(context.viewSpan, 250);
  map.emit("keydown", { key: "Home", preventDefault() {} });
  assert.equal(context.cameraS, 0);
  map.emit("keydown", { key: "End", preventDefault() {} });
  assert.equal(context.cameraS + context.viewSpan, 10000);
});

test("emergency placement uses a nearby safe gap or reports when none exists", () => {
  const { context, ui, simulation } = controls();
  vm.runInContext('deployEmergencyAt({position: 150, lane: 2}, "fire")', context);
  assert.equal(simulation.vehicles.length, 2);
  assert.ok(Math.abs(simulation.vehicles[1].position - 150) >= 30);
  assert.match(ui.placementStatus.textContent, /safe gap/);

  simulation.vehicles = [100, 150, 200].map((position, id) => ({ id, position, lane: 2 }));
  vm.runInContext('deployEmergencyAt({position: 150, lane: 2}, "police")', context);
  assert.equal(simulation.vehicles.length, 3);
  assert.match(ui.placementStatus.textContent, /No safe space/);
});

test("the road context menu deploys the chosen emergency vehicle", () => {
  const { document, ui, simulation } = controls();
  const event = document.getElementById("road").emit("contextmenu", {
    clientX: 400, clientY: 36 + 178 / 6
  });
  assert.equal(event.defaultPrevented, true);
  assert.equal(ui.roadMenuActions.hidden, false);
  assert.equal(ui.vehicleMenuActions.hidden, true);
  ui.roadMenuActions.emit("click", {
    target: { closest: () => ({ dataset: { emergency: "ambulance" } }) }
  });
  assert.equal(simulation.vehicles[1].emergencyType, "ambulance");
  assert.equal(simulation.vehicles[1].position, 400);
  assert.equal(ui.vehicleMenu.hidden, true);
});

test("the road context menu places a wreck at the chosen divider", () => {
  const { document, ui, simulation } = controls();
  document.getElementById("road").emit("contextmenu", {
    clientX: 400, clientY: 36 + 178 / 3
  });
  ui.menuPlaceWreckBtn.emit("click");
  assert.equal(simulation.vehicles[1].position, 400);
  assert.equal(simulation.vehicles[1].lane, 1.5);
  assert.equal(simulation.vehicles[1].crashed, true);
  assert.equal(simulation.crashCount, 1);
  assert.equal(ui.vehicleMenu.hidden, true);
  assert.equal(ui.placementStatus.textContent, "Wreck placed.");
});

test("drawing a closure and removing it from its context menu", () => {
  const { document, ui, simulation } = controls();
  const road = document.getElementById("road");
  road.emit("contextmenu", { clientX: 400, clientY: 36 + 178 / 6 });
  ui.menuDrawClosureBtn.emit("click");
  road.emit("pointerdown", { button: 0, pointerId: 1, clientX: 300, clientY: 36 + 178 / 6 });
  road.emit("pointermove", { pointerId: 1, clientX: 400 });
  road.emit("pointerup", { pointerId: 1 });
  assert.equal(simulation.hazards.length, 1);
  assert.deepEqual(simulation.hazards[0], { id: 1, type: "closure", start: 300, end: 400, lane: 2 });
  road.emit("contextmenu", { clientX: 350, clientY: 36 + 178 / 6 });
  assert.equal(ui.menuRemoveHazardBtn.hidden, false);
  ui.menuRemoveHazardBtn.emit("click");
  assert.equal(simulation.hazards.length, 0);
});

test("closure handles resize both ends without changing the hazard until release", () => {
  const { context, document, simulation } = controls();
  const road = document.getElementById("road");
  simulation.addHazard("closure", 300, 400, 2);
  const hazard = simulation.hazards[0];
  const y = 36 + 178 / 6;
  road.emit("pointermove", { clientX: 300, clientY: y });
  assert.equal(road.style.cursor, "ew-resize");
  road.emit("pointerdown", { button: 0, pointerId: 1, clientX: 300, clientY: y });
  road.emit("pointermove", { pointerId: 1, clientX: 250 });
  assert.equal(hazard.start, 300);
  assert.equal(vm.runInContext("closureDraft.start", context), 250);
  road.emit("pointerup", { pointerId: 1 });
  assert.equal(hazard.start, 250);
  road.emit("pointerdown", { button: 0, pointerId: 2, clientX: 400, clientY: y });
  road.emit("pointermove", { pointerId: 2, clientX: 500 });
  road.emit("pointerup", { pointerId: 2 });
  assert.equal(hazard.end, 500);
  road.emit("pointerdown", { button: 0, pointerId: 3, clientX: 500, clientY: y });
  road.emit("pointermove", { pointerId: 3, clientX: 200 });
  road.emit("pointerup", { pointerId: 3 });
  assert.equal(hazard.end, 260);
});

test("closure resize removes vehicles in extensions and can be cancelled", () => {
  const { document, ui, simulation } = controls();
  const road = document.getElementById("road");
  simulation.addHazard("closure", 300, 400, 2);
  const hazard = simulation.hazards[0];
  const y = 36 + 178 / 6;
  road.emit("pointerdown", { button: 0, pointerId: 1, clientX: 300, clientY: y });
  road.emit("pointermove", { pointerId: 1, clientX: 100 });
  road.emit("pointerup", { pointerId: 1 });
  assert.equal(hazard.start, 100);
  assert.equal(simulation.vehicles.length, 0);
  assert.match(ui.placementStatus.textContent, /1 vehicle removed/);
  road.emit("pointerdown", { button: 0, pointerId: 2, clientX: 400, clientY: y });
  road.emit("pointermove", { pointerId: 2, clientX: 500 });
  document.listeners.keydown({ key: "Escape", preventDefault() {} });
  road.emit("pointerup", { pointerId: 2 });
  assert.equal(hazard.end, 400);
  assert.match(ui.placementStatus.textContent, /cancelled/);
});

test("road menu places an obstruction and clears hazards without removing vehicles", () => {
  const { document, ui, simulation } = controls();
  const road = document.getElementById("road");
  road.emit("contextmenu", { clientX: 400, clientY: 36 + 178 / 6 });
  ui.menuPlaceObstructionBtn.emit("click");
  assert.equal(simulation.hazards[0].type, "obstruction");
  road.emit("contextmenu", { clientX: 450, clientY: 36 + 178 / 6 });
  ui.menuClearHazardsBtn.emit("click");
  assert.equal(simulation.hazards.length, 0);
  assert.equal(simulation.vehicles.length, 1);
});

test("short closures are rejected and drawing can be cancelled", () => {
  const { document, ui, simulation } = controls();
  const road = document.getElementById("road");
  road.emit("contextmenu", { clientX: 400, clientY: 36 + 178 / 6 });
  ui.menuDrawClosureBtn.emit("click");
  road.emit("pointerdown", { button: 0, pointerId: 1, clientX: 300, clientY: 36 + 178 / 6 });
  road.emit("pointermove", { pointerId: 1, clientX: 305 });
  road.emit("pointerup", { pointerId: 1 });
  assert.match(ui.placementStatus.textContent, /at least 10 m/);
  assert.equal(simulation.hazards.length, 0);
  document.listeners.keydown({ key: "Escape", preventDefault() {} });
  assert.match(ui.placementStatus.textContent, /cancelled/);
});

test("drawing in either direction clears occupied closures and uses the pointer release position", () => {
  for (const [start, end] of [[100, 200], [200, 100]]) {
    const { context, document, ui, simulation } = controls();
    const road = document.getElementById("road");
    const y = 36 + 178 / 6;
    context.selectedId = 1;
    context.followCamera = true;
    road.emit("contextmenu", { clientX: 400, clientY: y });
    ui.menuDrawClosureBtn.emit("click");
    road.emit("pointerdown", { button: 0, pointerId: 1, clientX: start, clientY: y });
    road.emit("pointerup", { pointerId: 1, clientX: end, clientY: y });
    assert.deepEqual(simulation.hazards[0], { id: 1, type: "closure", start: 100, end: 200, lane: 2 });
    assert.equal(simulation.vehicles.length, 0);
    assert.equal(context.selectedId, null);
    assert.equal(context.followCamera, false);
    assert.match(ui.placementStatus.textContent, /1 vehicle removed/);
  }
});

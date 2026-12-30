function clampCamera() {
  const maxCam = Math.max(0, ROAD_LENGTH - viewSpan);
  cameraS = Math.max(0, Math.min(maxCam, cameraS));
  ui.cameraInfo.textContent = `View: ${(cameraS / 1000).toFixed(2)}–${((cameraS + viewSpan) / 1000).toFixed(2)} km · ${Math.round(viewSpan)} m`;
}

const toggleBtn = document.getElementById("toggleBtn");
toggleBtn.addEventListener("click", () => {
  paused = !paused;
  const label = paused ? "Resume simulation" : "Pause simulation";
  toggleBtn.title = label;
  toggleBtn.setAttribute("aria-label", label);
  toggleBtn.classList.toggle("is-paused", paused);
});

ui.heatmapBtn.addEventListener("click", () => {
  heatmapMode = !heatmapMode;
  const label = heatmapMode
    ? "Vehicle colors: speed heatmap (switch to archetype)"
    : "Vehicle colors: archetype (switch to speed heatmap)";
  ui.heatmapBtn.title = label;
  ui.heatmapBtn.setAttribute("aria-label", label);
  ui.heatmapBtn.classList.toggle("heatmap-on", heatmapMode);
  ui.legendRow.innerHTML = heatmapMode
    ? '<span><i class="dot" style="background:#38d996"></i>95+ km/h</span>' +
      '<span><i class="dot" style="background:#f5c542"></i>55–94 km/h</span>' +
      '<span><i class="dot" style="background:#ff4d4f"></i>&lt;55 km/h</span>' +
      '<span><i class="dot" style="background:#ff7a00"></i>Crashed</span>'
    : '<span><i class="dot" style="background:#5da9ff"></i>Normal</span>' +
      '<span><i class="dot" style="background:#f5a623"></i>Camper (80k)</span>' +
      '<span><i class="dot" style="background:#ff4d4f"></i>Flusher</span>' +
      '<span><i class="dot" style="background:#b37feb"></i>Distracted</span>' +
      '<span><i class="dot" style="background:#36cfc9"></i>Late Exiter</span>' +
      '<span><i class="dot" style="background:#fadb14"></i>Straddler</span>' +
      '<span><i class="dot" style="background:#cbd5e1"></i>Truck</span>' +
      '<span><i class="dot" style="background:#7dd3fc"></i>Emergency vehicle</span>' +
      '<span><i class="dot" style="background:#ff7a00"></i>Crashed</span>';
});

document.getElementById("prefillBtn").addEventListener("click", () => {
  selectedId = null;
  followCamera = false;
  syncInspector();
  simulation.prefillHighway(PREFILL_COUNT);
});

ui.idealTrafficBtn.addEventListener("click", () => {
  simulation.idealTraffic = !simulation.idealTraffic;
  const enabled = simulation.idealTraffic;
  const label = enabled ? "Disable ideal traffic" : "Enable ideal traffic and refill highway";
  ui.idealTrafficBtn.setAttribute("aria-pressed", String(enabled));
  ui.idealTrafficBtn.setAttribute("aria-label", label);
  ui.idealTrafficBtn.title = label;
  ui.idealTrafficInfo.hidden = !enabled;
  for (const input of [ui.campers, ui.flushers, ui.brakers, ui.exiters, ui.straddlers]) {
    input.disabled = enabled;
  }
  if (enabled) {
    selectedId = null;
    followCamera = false;
    syncInspector();
    const placed = simulation.prefillHighway(PREFILL_COUNT);
    ui.placementStatus.textContent = `Ideal traffic on: ${placed} cars added. Existing wrecks and road hazards remain.`;
  } else {
    ui.placementStatus.textContent = "Ideal traffic off. New vehicles follow the driver mix.";
  }
});

document.getElementById("unfollowBtn").addEventListener("click", () => {
  followCamera = false;
  ui.followInfo.textContent = selectedId !== null ? `Inspecting #${selectedId} (free camera)` : "Click any car to inspect & follow";
});

document.getElementById("clearCrashesBtn").addEventListener("click", () => {
  simulation.vehicles = simulation.vehicles.filter((vehicle) => !vehicle.crashed);
  syncInspector();
});

document.getElementById("clearBtn").addEventListener("click", () => {
  simulation.clearRoad();
  cancelClosureDrawing();
  selectedId = null;
  followCamera = false;
  syncInspector();
  ui.followInfo.textContent = "Click any car to inspect & follow";
  ui.placementStatus.textContent = "";
});

function getSelectedCar() {
  if (selectedId === null) return null;
  return simulation.vehicles.find((vehicle) => vehicle.id === selectedId) || null;
}

let menuVehicleId = null;
let menuTrigger = null;
let menuRoadPosition = null;
let menuHazardId = null;
let closureDrawing = false;
let closureDraft = null;

function closeVehicleMenu(restoreFocus = false) {
  ui.vehicleMenu.hidden = true;
  ui.vehicleActionsBtn.setAttribute("aria-expanded", "false");
  menuVehicleId = null;
  menuRoadPosition = null;
  menuHazardId = null;
  if (restoreFocus && menuTrigger) menuTrigger.focus();
  menuTrigger = null;
}

function updateVehicleMenu(car) {
  ui.vehicleMenuTitle.textContent = `Vehicle #${car.id}`;
  ui.menuFollowBtn.textContent = followCamera ? "Stop following" : "Follow vehicle";
  ui.menuBrakeBtn.disabled = car.crashed;
  ui.menuCrashBtn.textContent = car.crashed ? "Clear wreck" : "Make wreck";
}

function openVehicleMenu(car, x, y, trigger, roadPosition = null, hazard = null) {
  menuVehicleId = car ? car.id : null;
  menuRoadPosition = roadPosition;
  menuHazardId = hazard ? hazard.id : null;
  menuTrigger = trigger;
  ui.vehicleMenuActions.hidden = !car;
  ui.roadMenuActions.hidden = !roadPosition;
  ui.menuRemoveHazardBtn.hidden = !hazard;
  ui.menuRemoveHazardBtn.textContent = hazard && hazard.type === "closure" ? "Remove lane closure" : "Remove obstruction";
  ui.menuClearHazardsBtn.disabled = simulation.hazards.length === 0;
  ui.vehicleMenu.setAttribute("aria-label", car ? (roadPosition ? "Vehicle and road actions" : "Vehicle actions") : "Road actions");
  if (car) updateVehicleMenu(car);
  else ui.vehicleMenuTitle.textContent = "Road actions";
  ui.vehicleMenu.hidden = false;
  ui.vehicleActionsBtn.setAttribute("aria-expanded", String(trigger === ui.vehicleActionsBtn));
  const rect = ui.vehicleMenu.getBoundingClientRect();
  ui.vehicleMenu.style.left = `${Math.max(0, Math.min(x, window.innerWidth - rect.width))}px`;
  ui.vehicleMenu.style.top = `${Math.max(0, Math.min(y, window.innerHeight - rect.height))}px`;
  (car ? ui.menuFollowBtn : ui.roadMenuActions.querySelector("button")).focus();
}

function syncInspector() {
  const car = getSelectedCar();
  if (!car) {
    ui.inspector.classList.remove("open");
    if (menuVehicleId !== null) closeVehicleMenu();
    return;
  }
  if (menuVehicleId !== null) {
    if (menuVehicleId !== car.id) closeVehicleMenu();
    else updateVehicleMenu(car);
  }
  ui.inspector.classList.add("open");
  const status = car.crashed ? "CRASHED" : (car.exiting ? "EXITING" : `${Math.round(car.speed * 3.6)} km/h`);
  const name = car.archetype === "emergency"
    ? ({ police: "Police", ambulance: "Ambulance", fire: "Fire truck" })[car.emergencyType]
    : car.archetype === "truck" ? "Truck" : "Car";
  ui.inspTitle.textContent = `${name} #${car.id} — ${(car.position / 1000).toFixed(2)} km (${status})`;
  ui.inspArchetype.value = car.archetype;
  ui.inspDestination.textContent = car.targetExitS === null ? "Road end" : `Exit ${(car.targetExitS / 1000).toFixed(2)} km`;

  const cruiseK = Math.round(car.cruiseSpeed * 3.6);
  const curK = Math.round(car.speed * 3.6);
  ui.inspCruise.value = String(cruiseK);
  ui.inspCruiseVal.textContent = `${cruiseK} km/h`;
  ui.inspSpeed.value = String(curK);
  ui.inspSpeedVal.textContent = `${curK} km/h`;
  ui.inspHeadway.value = car.headway.toFixed(2);
  ui.inspHeadwayVal.textContent = `${car.headway.toFixed(2)} s`;
  ui.inspCourtesy.value = String(car.courtesy);
  ui.inspCourtesyVal.textContent = `${car.courtesy}%`;
  ui.inspPrefLane.value = String(car.preferredLane);
  ui.inspPrefLaneVal.textContent = Number(car.preferredLane).toFixed(1);
  ui.inspLane.value = car.lane.toFixed(1);
  ui.inspLaneVal.textContent = car.lane.toFixed(1);
  ui.inspAvgSpeed.textContent = car.trip.averageSpeed !== null ? `${(car.trip.averageSpeed * 3.6).toFixed(1)} km/h` : "—";
  ui.inspMaxSpeed.textContent = `${(car.trip.maxSpeed * 3.6).toFixed(1)} km/h`;
  ui.inspTripTime.textContent = `${car.trip.time.toFixed(1)} s`;
  ui.inspStoppedTime.textContent = `${car.trip.stoppedTime.toFixed(1)} s`;
}

function renderRouteSettings() {
  const speedFields = (prefix, settings) =>
    `<label>Average (km/h)<input id="${prefix}Avg" type="number" min="1" max="300" value="${settings.averageSpeed}" /></label>` +
    `<label>Maximum (km/h)<input id="${prefix}Max" type="number" min="1" max="300" value="${settings.maxSpeed}" /></label>`;
  ui.routeSettings.innerHTML = simulation.entrySettings.map((settings, index) =>
    `<details id="entryPanel${index}" class="route-panel" name="route-settings"><summary>${index === 0 ? "Main entry" : ON_RAMPS[index - 1].label}</summary><div class="route-fields">` +
    (index === 0 ? "" : `<label>Inflow (cars/s)<input id="entry${index}Rate" type="number" min="0" max="3" step="0.025" value="${settings.rate}" /></label>`) +
    speedFields(`entry${index}`, settings) + (index === 0 ? "" :
      `<button id="deleteEntry${index}" type="button">Delete entry</button>`) + "</div></details>").join("") +
    simulation.exitSettings.map((settings, index) =>
      `<details id="exitPanel${index}" class="route-panel" name="route-settings"><summary>${EXITS[index].label} <span id="destinationShare${index}"></span></summary><div class="route-fields">` + speedFields(`exit${index}`, settings) +
      `<label>Destination weight<input id="destination${index}" type="number" min="0" step="any" value="${simulation.destinationWeights[index]}" /></label>` +
      `<button id="deleteExit${index}" type="button">Delete exit</button></div></details>`).join("") +
    `<label>Road end weight <span id="destinationShare${EXITS.length}"></span><input id="destination${EXITS.length}" type="number" min="0" step="any" value="${simulation.destinationWeights[EXITS.length]}" /></label>`;
  const updateShares = () => {
    const weights = simulation.destinationWeights.map((weight, index) => {
      const text = document.getElementById(`destination${index}`).value.trim();
      return text === "" ? NaN : Number(text);
    });
    const valid = weights.every((weight) => Number.isFinite(weight) && weight >= 0);
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    weights.forEach((weight, index) => {
      document.getElementById(`destinationShare${index}`).textContent =
        valid && total > 0 && Number.isFinite(total) ? `(${(100 * (weight / total)).toFixed(1)}%)` : "(set valid weights)";
    });
  };
  simulation.destinationWeights.forEach((weight, index) =>
    document.getElementById(`destination${index}`).addEventListener("input", updateShares));
  updateShares();
  const bindPanel = (id, position) => {
    const panel = document.getElementById(id);
    const showRoute = () => {
      followCamera = false;
      cameraS = position - viewSpan * 0.5;
      clampCamera();
    };
    panel.addEventListener("toggle", () => { if (panel.open) showRoute(); });
    panel.addEventListener("focusin", (event) => {
      if (event.target !== panel.querySelector("summary")) showRoute();
    });
    panel.addEventListener("input", showRoute);
  };
  simulation.entrySettings.forEach((settings, index) =>
    bindPanel(`entryPanel${index}`, index === 0 ? 0 : ON_RAMPS[index - 1].position));
  EXITS.forEach((exit, index) => bindPanel(`exitPanel${index}`, exit.position));
  const bindDelete = (id, exiting, index) => document.getElementById(id).addEventListener("click", () => {
    if (!applyRouteSettings()) return;
    if (!simulation.removeRoute(exiting, index)) {
      ui.routeStatus.textContent = "Could not delete that ramp.";
      return;
    }
    renderRouteSettings();
    syncInspector();
    ui.routeStatus.textContent = exiting
      ? "Exit deleted. Assigned cars continue to road end; cars already exiting finish. Its weight moves to road end."
      : "Entry deleted. Cars already merging finish.";
  });
  ON_RAMPS.forEach((route, index) => bindDelete(`deleteEntry${index + 1}`, false, index));
  EXITS.forEach((route, index) => bindDelete(`deleteExit${index}`, true, index));
}
renderRouteSettings();

function rampGeometry(position, exiting, rect) {
  const laneHeight = (rect.height - 102) / 3;
  const laneY = rect.height - 66 - laneHeight / 2;
  const outsideY = rect.height + laneHeight / 2 + 12;
  const start = exiting ? position - 25 : position - RAMP_LENGTH * 0.65;
  const end = exiting ? start + RAMP_LENGTH : position;
  const startX = (start - cameraS) * rect.width / viewSpan;
  const endX = (end - cameraS) * rect.width / viewSpan;
  const startY = exiting ? laneY : outsideY;
  const endY = exiting ? outsideY : laneY;
  return { startX, endX, startY, endY, halfWidth: laneHeight / 2,
    angle: Math.atan2(endY - startY, endX - startX) };
}

function rampYAt(path, x) {
  return path.startY + (path.endY - path.startY) * (x - path.startX) / (path.endX - path.startX);
}

function openRoutePanel(panel) {
  ui.routesPanel.open = true;
  panel.open = true;
  panel.scrollIntoView({ behavior: "smooth", block: "nearest" });
  panel.querySelector("summary").focus({ preventScroll: true });
}

function openRouteAt(mx, my, rect) {
  const roadBottom = rect.height - 66;
  let panelId = null;
  if (cameraS === 0 && mx >= 0 && mx <= 12 && my >= 36 && my <= roadBottom) {
    panelId = "entryPanel0";
  } else if (my >= roadBottom && my <= rect.height) {
    const routes = [
      ...EXITS.map((route, index) => ({ route, panelId: `exitPanel${index}`,
        exiting: true, labelOffset: -18 })),
      ...ON_RAMPS.map((route, index) => ({ route, panelId: `entryPanel${index + 1}`,
        exiting: false, labelOffset: -125 }))
    ];
    const hit = routes.find(({ route, exiting, labelOffset }) => {
      const x = (route.position - cameraS) * rect.width / viewSpan;
      const path = rampGeometry(route.position, exiting, rect);
      return (mx >= path.startX && mx <= path.endX && Math.abs(my - rampYAt(path, mx)) <= path.halfWidth) ||
        (my >= rect.height - 22 && my <= rect.height - 5 &&
          mx >= x + labelOffset && mx <= x + labelOffset + route.label.length * 7);
    });
    panelId = hit ? hit.panelId : null;
  }
  if (!panelId) return false;
  openRoutePanel(document.getElementById(panelId));
  return true;
}

function applyRouteSettings() {
  const read = (id) => {
    const text = document.getElementById(id).value.trim();
    return text === "" ? NaN : Number(text);
  };
  const entries = simulation.entrySettings.map((settings, index) => ({
    averageSpeed: read(`entry${index}Avg`), maxSpeed: read(`entry${index}Max`),
    ...(index > 0 ? { rate: read(`entry${index}Rate`) } : {})
  }));
  const exits = simulation.exitSettings.map((settings, index) => ({
    averageSpeed: read(`exit${index}Avg`), maxSpeed: read(`exit${index}Max`)
  }));
  const weights = simulation.destinationWeights.map((weight, index) => read(`destination${index}`));
  if ([...entries, ...exits].some((settings) =>
    !Number.isFinite(settings.averageSpeed) || !Number.isFinite(settings.maxSpeed) ||
    settings.averageSpeed <= 0 || settings.averageSpeed > settings.maxSpeed || settings.maxSpeed > 300) ||
    entries.slice(1).some((settings) => !Number.isFinite(settings.rate) || settings.rate < 0 || settings.rate > 3)) {
    ui.routeStatus.textContent = "Use speeds from 1 to 300 km/h, average no higher than maximum, and entry rates from 0 to 3 cars/s.";
    return false;
  }
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  if (weights.some((weight) => !Number.isFinite(weight) || weight < 0) ||
      !Number.isFinite(totalWeight) || totalWeight <= 0) {
    ui.routeStatus.textContent = "Use nonnegative destination weights with at least one positive value. Percentages are calculated automatically.";
    return false;
  }
  simulation.entrySettings = entries;
  simulation.exitSettings = exits;
  simulation.destinationWeights = weights;
  simulation.entryAccums.fill(0);
  ui.routeStatus.textContent = "Traffic settings applied. Existing cars keep their destinations and ramp speeds.";
  return true;
}
ui.applyRoutesBtn.addEventListener("click", applyRouteSettings);

for (const [button, exiting] of [[ui.menuAddEntryBtn, false], [ui.menuAddExitBtn, true]]) {
  button.addEventListener("click", () => {
    if (!menuRoadPosition) return;
    const position = Math.round(menuRoadPosition.position);
    closeVehicleMenu(true);
    if (!Number.isFinite(position) || position < RAMP_LENGTH || position > ROAD_LENGTH - RAMP_LENGTH ||
        [...EXITS, ...ON_RAMPS].some((route) => Math.abs(route.position - position) < RAMP_LENGTH)) {
      ui.placementStatus.textContent = ui.routeStatus.textContent =
        "Place ramps from 0.085 to 9.915 km, at least 85 m apart.";
      return;
    }
    if (!applyRouteSettings()) {
      ui.placementStatus.textContent = ui.routeStatus.textContent;
      return;
    }
    if (!simulation.addRoute(exiting, position)) {
      ui.placementStatus.textContent = ui.routeStatus.textContent = "Could not add that ramp.";
      return;
    }
    renderRouteSettings();
    const index = (exiting ? EXITS : ON_RAMPS).findIndex((route) => route.position === position);
    const panel = document.getElementById(`${exiting ? "exit" : "entry"}Panel${index + (exiting ? 0 : 1)}`);
    openRoutePanel(panel);
    ui.placementStatus.textContent = ui.routeStatus.textContent =
      `${exiting ? "Exit" : "Entry"} added at ${position / 1000} km.`;
  });
}

ui.inspArchetype.addEventListener("change", () => {
  const car = getSelectedCar();
  if (!car) return;
  car.setArchetype(ui.inspArchetype.value);
  syncInspector();
});

ui.inspCruise.addEventListener("input", () => {
  const car = getSelectedCar();
  if (!car) return;
  const val = Number(ui.inspCruise.value);
  car.cruiseSpeed = kmh(val);
  ui.inspCruiseVal.textContent = `${val} km/h`;
});

ui.inspSpeed.addEventListener("input", () => {
  const car = getSelectedCar();
  if (!car) return;
  const val = Number(ui.inspSpeed.value);
  car.setSpeed(kmh(val));
  ui.inspSpeedVal.textContent = `${val} km/h`;
  ui.inspMaxSpeed.textContent = `${(car.trip.maxSpeed * 3.6).toFixed(1)} km/h`;
});

ui.inspHeadway.addEventListener("input", () => {
  const car = getSelectedCar();
  if (!car) return;
  const val = Number(ui.inspHeadway.value);
  car.headway = val;
  ui.inspHeadwayVal.textContent = `${val.toFixed(2)} s`;
});

ui.inspCourtesy.addEventListener("input", () => {
  const car = getSelectedCar();
  if (!car) return;
  const val = Number(ui.inspCourtesy.value);
  car.courtesy = val;
  car.courtesyRequest = null;
  ui.inspCourtesyVal.textContent = `${val}%`;
});

ui.inspPrefLane.addEventListener("input", () => {
  const car = getSelectedCar();
  if (!car) return;
  const val = Number(ui.inspPrefLane.value);
  car.preferredLane = val;
  ui.inspPrefLaneVal.textContent = val.toFixed(1);
});

ui.inspLane.addEventListener("input", () => {
  const car = getSelectedCar();
  if (!car) return;
  const val = Number(ui.inspLane.value);
  car.lane = val;
  car.targetLane = val;
  ui.inspLaneVal.textContent = val.toFixed(1);
});

ui.vehicleActionsBtn.addEventListener("click", () => {
  const car = getSelectedCar();
  if (!car) return;
  if (!ui.vehicleMenu.hidden) {
    closeVehicleMenu();
    return;
  }
  const rect = ui.vehicleActionsBtn.getBoundingClientRect();
  openVehicleMenu(car, rect.left, rect.bottom, ui.vehicleActionsBtn);
});

ui.menuFollowBtn.addEventListener("click", () => {
  if (!getSelectedCar() || selectedId !== menuVehicleId) return closeVehicleMenu();
  followCamera = !followCamera;
  closeVehicleMenu(true);
});

ui.menuBrakeBtn.addEventListener("click", () => {
  const car = getSelectedCar();
  if (!car || car.id !== menuVehicleId || car.crashed) return closeVehicleMenu();
  car.brakeTapTimer = 1.4;
  closeVehicleMenu(true);
});

ui.menuCrashBtn.addEventListener("click", () => {
  const car = getSelectedCar();
  if (!car || car.id !== menuVehicleId) return closeVehicleMenu();
  if (car.toggleWreck()) simulation.crashCount++;
  syncInspector();
  closeVehicleMenu(true);
});

ui.menuDeleteBtn.addEventListener("click", () => {
  if (!getSelectedCar() || selectedId !== menuVehicleId) return closeVehicleMenu();
  closeVehicleMenu(true);
  simulation.vehicles = simulation.vehicles.filter((vehicle) => vehicle.id !== selectedId);
  selectedId = null;
  followCamera = false;
  syncInspector();
  ui.followInfo.textContent = "Click any car to inspect & follow";
});

ui.inspCloseBtn.addEventListener("click", () => {
  selectedId = null;
  followCamera = false;
  syncInspector();
});

document.addEventListener("pointerdown", (event) => {
  if (!ui.vehicleMenu.hidden && !ui.vehicleMenu.contains(event.target) && event.target !== ui.vehicleActionsBtn) {
    closeVehicleMenu();
  }
});
document.addEventListener("keydown", (event) => {
  if ((closureDrawing || closureDraft?.hazardId) && event.key === "Escape") {
    event.preventDefault();
    const resizing = Boolean(closureDraft?.hazardId);
    cancelClosureDrawing();
    ui.placementStatus.textContent = resizing ? "Lane closure resize cancelled." : "Lane closure cancelled.";
    return;
  }
  if (ui.vehicleMenu.hidden) return;
  if (event.key === "Escape") {
    event.preventDefault();
    closeVehicleMenu(true);
  } else if (event.key === "Tab") {
    closeVehicleMenu();
  } else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
    event.preventDefault();
    const items = Array.from(ui.vehicleMenu.querySelectorAll("button:not(:disabled)"))
      .filter((item) => !item.closest("[hidden]"));
    const current = items.indexOf(document.activeElement);
    const index = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1
      : (current + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
    items[index].focus();
  }
});
window.addEventListener("resize", () => closeVehicleMenu());
window.addEventListener("wheel", (event) => {
  if (!ui.vehicleMenu.contains(event.target)) closeVehicleMenu();
}, { passive: true });
window.addEventListener("touchmove", () => closeVehicleMenu(), { passive: true });

let mapDrag = null;
function minimapDragMode(clientX, rect) {
  const x = clientX - rect.left;
  const left = cameraS / ROAD_LENGTH * rect.width;
  const right = (cameraS + viewSpan) / ROAD_LENGTH * rect.width;
  const edge = Math.min(4, (right - left) / 3);
  if (x >= left - 8 && x <= left + edge) return "left";
  if (x >= right - edge && x <= right + 8) return "right";
  if (x > left && x < right) return "move";
  return "jump";
}

minimap.addEventListener("pointerdown", (event) => {
  if (event.button !== 0) return;
  const rect = minimap.getBoundingClientRect();
  let mode = minimapDragMode(event.clientX, rect);
  followCamera = false;
  if (mode === "jump") {
    cameraS = (event.clientX - rect.left) / rect.width * ROAD_LENGTH - viewSpan / 2;
    clampCamera();
    mode = "move";
  }
  mapDrag = { mode, x: event.clientX, start: cameraS, span: viewSpan, pointerId: event.pointerId };
  minimap.setPointerCapture(event.pointerId);
  event.preventDefault();
});

minimap.addEventListener("pointermove", (event) => {
  const rect = minimap.getBoundingClientRect();
  if (!mapDrag || event.pointerId !== mapDrag.pointerId) {
    const mode = minimapDragMode(event.clientX, rect);
    minimap.style.cursor = mode === "left" || mode === "right" ? "ew-resize" : "grab";
    return;
  }
  const delta = (event.clientX - mapDrag.x) / rect.width * ROAD_LENGTH;
  const end = mapDrag.start + mapDrag.span;
  if (mapDrag.mode === "move") {
    cameraS = mapDrag.start + delta;
  } else if (mapDrag.mode === "left") {
    cameraS = Math.max(0, end - MAX_VIEW_SPAN, Math.min(end - MIN_VIEW_SPAN, mapDrag.start + delta));
    viewSpan = end - cameraS;
  } else {
    const right = Math.min(ROAD_LENGTH, mapDrag.start + MAX_VIEW_SPAN,
      Math.max(mapDrag.start + MIN_VIEW_SPAN, end + delta));
    cameraS = mapDrag.start;
    viewSpan = right - cameraS;
  }
  clampCamera();
});

function finishMapDrag(event) {
  if (mapDrag && event.pointerId === mapDrag.pointerId) mapDrag = null;
}
minimap.addEventListener("pointerup", finishMapDrag);
minimap.addEventListener("pointercancel", finishMapDrag);
minimap.addEventListener("lostpointercapture", finishMapDrag);
minimap.addEventListener("keydown", (event) => {
  const step = event.shiftKey ? 250 : 25;
  if (event.key === "ArrowLeft") cameraS -= step;
  else if (event.key === "ArrowRight") cameraS += step;
  else if (event.key === "Home") cameraS = 0;
  else if (event.key === "End") cameraS = ROAD_LENGTH - viewSpan;
  else if (["+", "=", "-", "_"].includes(event.key)) {
    const center = cameraS + viewSpan / 2;
    viewSpan = Math.max(MIN_VIEW_SPAN, Math.min(MAX_VIEW_SPAN,
      viewSpan + (event.key === "+" || event.key === "=" ? -25 : 25)));
    cameraS = center - viewSpan / 2;
  } else return;
  event.preventDefault();
  followCamera = false;
  clampCamera();
});

function dropWreckAt(s, lane) {
  const clampedS = Math.max(40, Math.min(ROAD_LENGTH - 40, s));
  const clampedLane = Math.max(0, Math.min(2, Math.round(lane * 2) / 2));
  simulation.vehicles.push(Vehicle.createWreck(clampedS, clampedLane));
  simulation.crashCount++;
}

function findVehicleAt(mx, my, rect) {
  const roadTop = 36;
  const laneH = (rect.height - 102) / 3;
  const pxPerM = rect.width / viewSpan;
  let picked = null;
  let bestDist = 30;
  for (const vehicle of simulation.vehicles) {
    if (vehicle.exiting || vehicle.position < cameraS - 20 || vehicle.position > cameraS + viewSpan + 20) continue;
    const carW = Math.max(8, vehicle.footprint * pxPerM);
    const cx = (vehicle.position - cameraS) * pxPerM - carW * 0.5;
    const cy = roadTop + (2 - vehicle.lane + 0.5) * laneH;
    const dist = Math.hypot(Math.max(0, Math.abs(mx - cx) - carW * 0.5), my - cy);
    if (dist < bestDist) {
      bestDist = dist;
      picked = vehicle;
    }
  }
  return picked;
}

function roadPositionAt(mx, my, rect) {
  const roadTop = 36;
  const roadHeight = rect.height - 102;
  if (my < roadTop || my > roadTop + roadHeight) return null;
  const laneH = roadHeight / 3;
  const lane = 2 - ((my - roadTop) / laneH - 0.5);
  return {
    position: Math.max(30, Math.min(ROAD_LENGTH - 30, cameraS + mx / rect.width * viewSpan)),
    lane: Math.max(0, Math.min(2, Math.round(lane))),
    wreckLane: Math.max(0, Math.min(2, Math.round(lane * 2) / 2))
  };
}

function findHazardAt(mx, position, rect) {
  const roadPosition = cameraS + mx / rect.width * viewSpan;
  const tolerance = 8 / rect.width * viewSpan;
  return [...simulation.hazards].reverse().find((hazard) =>
    hazard.lane === position.lane &&
    roadPosition >= hazard.start - tolerance && roadPosition <= hazard.end + tolerance
  ) || null;
}

function findClosureHandle(mx, my, rect) {
  const position = roadPositionAt(mx, my, rect);
  if (!position) return null;
  for (const hazard of [...simulation.hazards].reverse()) {
    if (hazard.type !== "closure" || hazard.lane !== position.lane) continue;
    const startX = (hazard.start - cameraS) / viewSpan * rect.width;
    const endX = (hazard.end - cameraS) / viewSpan * rect.width;
    const startDistance = Math.abs(mx - startX);
    const endDistance = Math.abs(mx - endX);
    if (Math.min(startDistance, endDistance) <= 8) {
      return { hazard, edge: startDistance <= endDistance ? "start" : "end" };
    }
  }
  return null;
}

function cancelClosureDrawing() {
  if (closureDraft) skipRoadClick = true;
  closureDrawing = false;
  closureDraft = null;
  canvas.classList.remove("closure-drawing");
}

function reportClosureChange(message, previousCount) {
  const removed = previousCount - simulation.vehicles.length;
  if (selectedId !== null && !getSelectedCar()) {
    selectedId = null;
    followCamera = false;
    ui.followInfo.textContent = "Click any car to inspect & follow";
    syncInspector();
  }
  ui.placementStatus.textContent = removed
    ? `${message} ${removed} vehicle${removed === 1 ? "" : "s"} removed from the closure area.`
    : message;
}

function addRoadHazard(type, start, end, lane) {
  const previousCount = simulation.vehicles.length;
  if (!simulation.addHazard(type, start, end, lane)) {
    ui.placementStatus.textContent = "Cannot place a road hazard on a vehicle. Choose a clear section.";
    return false;
  }
  if (type === "closure") {
    reportClosureChange(`Lane closure placed (${Math.round(Math.abs(end - start))} m). Drag either end to resize.`, previousCount);
  } else {
    ui.placementStatus.textContent = "Obstruction placed.";
  }
  return true;
}

ui.menuPlaceObstructionBtn.addEventListener("click", () => {
  if (!menuRoadPosition) return;
  const { position, lane } = menuRoadPosition;
  closeVehicleMenu(true);
  addRoadHazard("obstruction", Math.max(0, position - 2.5), Math.min(ROAD_LENGTH, position + 2.5), lane);
});

ui.menuDrawClosureBtn.addEventListener("click", () => {
  closeVehicleMenu(true);
  followCamera = false;
  closureDrawing = true;
  canvas.classList.add("closure-drawing");
  ui.placementStatus.textContent = "Drag along a lane to draw a closure (minimum 10 m). Vehicles in or within 5 m of it will be removed. Press Escape to cancel.";
});

ui.menuRemoveHazardBtn.addEventListener("click", () => {
  const hazard = simulation.hazards.find((item) => item.id === menuHazardId);
  closeVehicleMenu(true);
  if (!hazard) {
    ui.placementStatus.textContent = "That road hazard no longer exists.";
    return;
  }
  simulation.hazards = simulation.hazards.filter((item) => item.id !== hazard.id);
  ui.placementStatus.textContent = hazard.type === "closure" ? "Lane closure removed." : "Obstruction removed.";
});

ui.menuClearHazardsBtn.addEventListener("click", () => {
  const count = simulation.hazards.length;
  closeVehicleMenu(true);
  simulation.hazards = [];
  ui.placementStatus.textContent = `${count} road hazard${count === 1 ? "" : "s"} cleared.`;
});

function deployEmergencyAt(roadPosition, type) {
  const { position, lane } = roadPosition;
  const minPosition = Math.max(30, cameraS);
  const maxPosition = Math.min(ROAD_LENGTH - 30, cameraS + viewSpan);
  const candidates = [position];
  for (const car of simulation.vehicles) {
    if (Math.abs(car.position - position) <= 80) {
      candidates.push(car.position - 30.01, car.position + 30.01);
    }
  }
  for (const hazard of simulation.hazards) {
    if (hazard.lane === lane) candidates.push(hazard.start - 30.01, hazard.end + 30.01);
  }
  const safePosition = candidates
    .filter((candidate) => candidate >= minPosition && candidate <= maxPosition && Math.abs(candidate - position) <= 50)
    .sort((a, b) => Math.abs(a - position) - Math.abs(b - position))
    .find((candidate) => simulation.hasClearanceAt(candidate, lane, 30));
  if (safePosition === undefined) {
    ui.placementStatus.textContent = "No safe space nearby in that lane. Choose another spot.";
    return false;
  }

  const vehicle = Vehicle.createEmergency(safePosition, lane, type);
  simulation.vehicles.push(vehicle);
  selectedId = vehicle.id;
  followCamera = true;
  syncInspector();
  const name = { police: "Police", ambulance: "Ambulance", fire: "Fire truck" }[type];
  const offset = Math.round(Math.abs(safePosition - position));
  ui.placementStatus.textContent = offset > 0
    ? `${name} deployed ${offset} m from the chosen spot to maintain a safe gap.`
    : `${name} deployed.`;
  return true;
}

ui.menuPlaceWreckBtn.addEventListener("click", () => {
  if (!menuRoadPosition) return;
  const { position, wreckLane } = menuRoadPosition;
  closeVehicleMenu(true);
  dropWreckAt(position, wreckLane);
  ui.placementStatus.textContent = "Wreck placed.";
});

ui.roadMenuActions.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-emergency]");
  if (!button || !menuRoadPosition) return;
  const position = menuRoadPosition;
  closeVehicleMenu(true);
  deployEmergencyAt(position, button.dataset.emergency);
});

let skipRoadClick = false;
canvas.addEventListener("pointerdown", (event) => {
  if (event.button !== 0) return;
  skipRoadClick = false;
  const rect = canvas.getBoundingClientRect();
  if (!closureDrawing) {
    const handle = findClosureHandle(event.clientX - rect.left, event.clientY - rect.top, rect);
    if (!handle) return;
    closeVehicleMenu();
    followCamera = false;
    closureDraft = {
      start: handle.hazard.start, end: handle.hazard.end, lane: handle.hazard.lane,
      hazardId: handle.hazard.id, edge: handle.edge, pointerId: event.pointerId
    };
    ui.placementStatus.textContent = "Drag to resize. Vehicles in or within 5 m of the extension will be removed. Press Escape to cancel.";
    canvas.setPointerCapture(event.pointerId);
    event.preventDefault();
    return;
  }
  const position = roadPositionAt(event.clientX - rect.left, event.clientY - rect.top, rect);
  if (!position) {
    ui.placementStatus.textContent = "Start the closure within a highway lane.";
    return;
  }
  closureDraft = { start: position.position, end: position.position, lane: position.lane, pointerId: event.pointerId };
  canvas.setPointerCapture(event.pointerId);
  event.preventDefault();
});

function updateClosureDraftPosition(event) {
  const rect = canvas.getBoundingClientRect();
  const x = Math.max(0, Math.min(rect.width, event.clientX - rect.left));
  const position = Math.max(0, Math.min(ROAD_LENGTH, cameraS + x / rect.width * viewSpan));
  if (closureDraft.hazardId) {
    if (closureDraft.edge === "start") closureDraft.start = Math.min(position, closureDraft.end - 10);
    else closureDraft.end = Math.max(position, closureDraft.start + 10);
  } else {
    closureDraft.end = position;
  }
}

canvas.addEventListener("pointermove", (event) => {
  if (!closureDraft || event.pointerId !== closureDraft.pointerId) {
    if (!closureDrawing) {
      const rect = canvas.getBoundingClientRect();
      canvas.style.cursor = findClosureHandle(event.clientX - rect.left, event.clientY - rect.top, rect)
        ? "ew-resize" : "";
    }
    return;
  }
  updateClosureDraftPosition(event);
});

canvas.addEventListener("pointerup", (event) => {
  if (!closureDraft || event.pointerId !== closureDraft.pointerId) return;
  if (Number.isFinite(event.clientX)) updateClosureDraftPosition(event);
  const { start, end, lane, hazardId } = closureDraft;
  closureDraft = null;
  skipRoadClick = true;
  if (hazardId) {
    const previousCount = simulation.vehicles.length;
    if (simulation.resizeClosure(hazardId, start, end)) {
      reportClosureChange(`Lane closure resized (${Math.round(end - start)} m).`, previousCount);
    } else {
      ui.placementStatus.textContent = "Cannot resize the closure; it may have been removed.";
    }
  } else if (Math.abs(end - start) < 10) {
    ui.placementStatus.textContent = "Closure must be at least 10 m. Drag again or press Escape.";
  } else if (addRoadHazard("closure", start, end, lane)) {
    cancelClosureDrawing();
  }
});

function cancelClosureDrag(event) {
  if (closureDraft && event.pointerId === closureDraft.pointerId) {
    const resizing = Boolean(closureDraft.hazardId);
    closureDraft = null;
    ui.placementStatus.textContent = resizing
      ? "Lane closure resize cancelled."
      : "Drag along a lane to draw a closure, or press Escape to cancel.";
  }
}
canvas.addEventListener("pointercancel", cancelClosureDrag);
canvas.addEventListener("lostpointercapture", cancelClosureDrag);

canvas.addEventListener("click", (e) => {
  if (skipRoadClick) {
    skipRoadClick = false;
    return;
  }
  if (closureDrawing) return;
  const rect = canvas.getBoundingClientRect();
  const mx = e.clientX - rect.left;
  const my = e.clientY - rect.top;

  const picked = findVehicleAt(mx, my, rect);
  if (picked) {
    selectedId = picked.id;
    followCamera = true;
    syncInspector();
  } else {
    followCamera = false;
    if (openRouteAt(mx, my, rect)) return;
    ui.followInfo.textContent = selectedId !== null ? `Inspecting #${selectedId} (free camera)` : "Click any car to inspect & follow";
  }
});

canvas.addEventListener("contextmenu", (event) => {
  if (closureDrawing) {
    event.preventDefault();
    cancelClosureDrawing();
    ui.placementStatus.textContent = "Lane closure cancelled.";
    return;
  }
  const rect = canvas.getBoundingClientRect();
  const mx = event.clientX - rect.left;
  const my = event.clientY - rect.top;
  const car = findVehicleAt(mx, my, rect);
  const position = roadPositionAt(mx, my, rect);
  if (!car && !position) {
    closeVehicleMenu();
    return;
  }
  event.preventDefault();
  followCamera = false;
  if (car) {
    selectedId = car.id;
    syncInspector();
  }
  const hazard = position ? findHazardAt(mx, position, rect) : null;
  openVehicleMenu(car, event.clientX, event.clientY, canvas, position, hazard);
});

function resizeCanvas(el, context) {
  const dpr = window.devicePixelRatio || 1;
  const rect = el.getBoundingClientRect();
  el.width = Math.max(1, Math.floor(rect.width * dpr));
  el.height = Math.max(1, Math.floor(rect.height * dpr));
  context.setTransform(dpr, 0, 0, dpr, 0, 0);
}
function resize() {
  resizeCanvas(minimap, mctx);
  resizeCanvas(canvas, ctx);
}
window.addEventListener("resize", resize);
resize();
clampCamera();

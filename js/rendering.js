function highwaySpeedColor(position) {
  const radius = 150;
  let totalSpeed = 0;
  let totalWeight = 0;
  for (const car of simulation.vehicles) {
    if (car.exiting || (car.merging && car.mergeProgress < 0.7)) continue;
    const weight = Math.max(0, 1 - Math.abs(car.position - position) / radius);
    totalSpeed += (car.crashed ? 0 : car.speed * 3.6) * weight;
    totalWeight += weight;
  }
  if (totalWeight === 0) return "#556275";

  const speed = totalSpeed / totalWeight;
  const low = speed < 55 ? [255, 77, 79] : [245, 197, 66];
  const high = speed < 55 ? [245, 197, 66] : [56, 217, 150];
  const t = speed < 55 ? Math.max(0, speed / 55) : Math.min(1, (speed - 55) / 40);
  const color = low.map((channel, i) => Math.round(channel + (high[i] - channel) * t));
  return `rgb(${color.join(", ")})`;
}

function highwaySpeedGradient(context, width, start, span) {
  const gradient = context.createLinearGradient(0, 0, width, 0);
  gradient.addColorStop(0, highwaySpeedColor(start));
  for (let position = Math.floor(start / 100) * 100 + 100; position < start + span; position += 100) {
    gradient.addColorStop((position - start) / span, highwaySpeedColor(position));
  }
  gradient.addColorStop(1, highwaySpeedColor(start + span));
  return gradient;
}

function drawMinimap() {
  const w = minimap.getBoundingClientRect().width;
  const h = minimap.getBoundingClientRect().height;
  mctx.clearRect(0, 0, w, h);

  mctx.fillStyle = "#232933";
  mctx.fillRect(0, 8, w, h - 16);

  mctx.strokeStyle = highwaySpeedGradient(mctx, w, 0, ROAD_LENGTH);
  mctx.lineWidth = 2;
  mctx.beginPath();
  mctx.moveTo(0, 9);
  mctx.lineTo(w, 9);
  mctx.moveTo(0, h - 9);
  mctx.lineTo(w, h - 9);
  mctx.stroke();

  for (const ex of EXITS) {
    const x = (ex.position / ROAD_LENGTH) * w;
    mctx.fillStyle = "#556275";
    mctx.fillRect(x, h - 8, 2, 6);
  }
  for (const rm of ON_RAMPS) {
    const x = (rm.position / ROAD_LENGTH) * w;
    mctx.fillStyle = "#36cfc9";
    mctx.fillRect(x, 2, 2, 5);
  }

  for (const d of simulation.vehicles) {
    if (d.exiting) continue;
    const x = (d.position / ROAD_LENGTH) * w;
    const y = 11 + ((2 - d.lane) / 2) * (h - 24);
    mctx.fillStyle = d.archetype === "emergency" && !d.crashed ? "#7dd3fc" : speedColor(d);
    mctx.fillRect(x - 1, y, d.crashed || d.archetype === "emergency" ? 4 : 2.5, d.crashed || d.archetype === "emergency" ? 4 : 3);
  }

  for (const hazard of simulation.hazards) {
    const x = hazard.start / ROAD_LENGTH * w;
    const y = 11 + ((2 - hazard.lane) / 2) * (h - 24);
    mctx.fillStyle = "#ff9f1a";
    mctx.fillRect(x, y, Math.max(4, (hazard.end - hazard.start) / ROAD_LENGTH * w), 4);
  }

  const winX = (cameraS / ROAD_LENGTH) * w;
  const winW = (viewSpan / ROAD_LENGTH) * w;
  mctx.fillStyle = "rgba(255, 255, 255, 0.12)";
  mctx.fillRect(winX, 5, winW, h - 10);
  mctx.strokeStyle = "#ffffff";
  mctx.lineWidth = 1.5;
  mctx.strokeRect(winX, 5, winW, h - 10);
  mctx.fillStyle = "#ffffff";
  mctx.fillRect(winX - 2, h / 2 - 7, 4, 14);
  mctx.fillRect(winX + winW - 2, h / 2 - 7, 4, 14);
}

function drawRoad() {
  const w = canvas.getBoundingClientRect().width;
  const h = canvas.getBoundingClientRect().height;
  ctx.clearRect(0, 0, w, h);

  const roadTop = 36;
  const roadHeight = h - 102;
  const laneH = roadHeight / 3;
  const pxPerM = w / viewSpan;

  ctx.fillStyle = "#262c36";
  ctx.fillRect(0, roadTop, w, roadHeight);

  const ramps = [
    ...EXITS.map((route) => ({ route, exiting: true })),
    ...ON_RAMPS.map((route) => ({ route, exiting: false }))
  ];
  for (const car of simulation.vehicles) {
    if (!car.exiting && !car.merging) continue;
    const position = car.exiting ? car.targetExitS : car.mergeStartS + RAMP_LENGTH * 0.65;
    if (!ramps.some((item) => item.exiting === car.exiting && item.route.position === position)) {
      ramps.push({ route: { position, label: "" }, exiting: car.exiting });
    }
  }
  for (const { route, exiting } of ramps) {
    if (route.position < cameraS - 120 || route.position > cameraS + viewSpan + 120) continue;
    const path = rampGeometry(route.position, exiting, { width: w, height: h });
    ctx.fillStyle = "#262c36";
    ctx.beginPath();
    ctx.moveTo(path.startX, path.startY - path.halfWidth);
    ctx.lineTo(path.endX, path.endY - path.halfWidth);
    ctx.lineTo(path.endX, path.endY + path.halfWidth);
    ctx.lineTo(path.startX, path.startY + path.halfWidth);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = exiting ? "#8b98a9" : "#6ee7b7";
    ctx.font = "11px system-ui, sans-serif";
    ctx.fillText(route.label, (route.position - cameraS) * pxPerM - (exiting ? 18 : 125), h - 8);
  }

  ctx.strokeStyle = highwaySpeedGradient(ctx, w, cameraS, viewSpan);
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(0, roadTop);
  ctx.lineTo(w, roadTop);
  ctx.moveTo(0, roadTop + roadHeight);
  ctx.lineTo(w, roadTop + roadHeight);
  ctx.stroke();

  ctx.strokeStyle = "rgba(255, 255, 255, 0.45)";
  ctx.setLineDash([12, 12]);
  ctx.lineDashOffset = (cameraS * pxPerM) % 24;
  for (let l = 1; l <= 2; l++) {
    const y = roadTop + l * laneH;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.lineDashOffset = 0;

  ctx.fillStyle = "#8b98a9";
  ctx.font = "11px system-ui, sans-serif";
  ctx.fillText(
    `Lane 2 (Fast 120+)  |  ${(cameraS / 1000).toFixed(2)} km - ${((cameraS + viewSpan) / 1000).toFixed(2)} km`,
    8,
    roadTop - 10
  );

  const hazards = closureDraft
    ? [...simulation.hazards.filter((hazard) => hazard.id !== closureDraft.hazardId),
      { type: "closure", start: Math.min(closureDraft.start, closureDraft.end),
        end: Math.max(closureDraft.start, closureDraft.end), lane: closureDraft.lane }]
    : simulation.hazards;
  for (const hazard of hazards) {
    if (hazard.end < cameraS || hazard.start > cameraS + viewSpan) continue;
    const startX = Math.max(0, (hazard.start - cameraS) * pxPerM);
    const endX = Math.min(w, (hazard.end - cameraS) * pxPerM);
    const y = roadTop + (2 - hazard.lane) * laneH + 4;
    const height = laneH - 8;
    const width = Math.max(5, endX - startX);
    ctx.save();
    ctx.fillStyle = hazard.type === "closure" ? "rgba(255, 159, 26, 0.30)" : "#ff9f1a";
    ctx.fillRect(startX, y, width, height);
    ctx.strokeStyle = "#ffb84d";
    ctx.lineWidth = 2;
    ctx.strokeRect(startX, y, width, height);
    if (hazard.type === "closure") {
      ctx.beginPath();
      ctx.rect(startX, y, width, height);
      ctx.clip();
      ctx.strokeStyle = "rgba(255, 184, 77, 0.65)";
      for (let x = startX - height; x < startX + width; x += 16) {
        ctx.beginPath();
        ctx.moveTo(x, y + height);
        ctx.lineTo(x + height, y);
        ctx.stroke();
      }
    }
    ctx.restore();
    if (hazard.type === "closure") {
      ctx.fillStyle = "#ffe0a6";
      for (const edge of [hazard.start, hazard.end]) {
        const x = (edge - cameraS) * pxPerM;
        if (x >= 0 && x <= w) ctx.fillRect(x - 2, y + height * 0.25, 4, height * 0.5);
      }
    }
  }

  for (const d of simulation.vehicles) {
    if (d.position < cameraS - 25 || d.position > cameraS + viewSpan + 25) continue;
    const carW = Math.max(8, d.footprint * pxPerM);
    const carH = Math.min(20, laneH * 0.42);
    const frontX = (d.position - cameraS) * pxPerM;
    const x = frontX - carW;
    let y = roadTop + (2 - d.lane + 0.5) * laneH - carH / 2;
    let rampPath = null;
    if (d.exiting) {
      rampPath = rampGeometry(d.targetExitS, true, { width: w, height: h });
    } else if (d.merging) {
      rampPath = rampGeometry(d.mergeStartS + RAMP_LENGTH * 0.65, false, { width: w, height: h });
    }
    if (rampPath) y = rampYAt(rampPath, frontX) - carH / 2;

    if (!d.crashed && !d.exiting && !d.merging && d.flashing && Math.floor(simulation.time * 16) % 2 === 0) {
      ctx.fillStyle = "rgba(255, 250, 205, 0.45)";
      ctx.beginPath();
      ctx.moveTo(frontX, y + 2);
      ctx.lineTo(frontX + 42, y - 10);
      ctx.lineTo(frontX + 42, y + carH + 10);
      ctx.lineTo(frontX, y + carH - 2);
      ctx.closePath();
      ctx.fill();
    }

    ctx.save();
    if (d.crashed) {
      ctx.translate(x + carW / 2, y + carH / 2);
      ctx.rotate(d.crashTilt);
      ctx.translate(-(x + carW / 2), -(y + carH / 2));
    } else if (rampPath) {
      ctx.translate(frontX, y + carH / 2);
      ctx.rotate(rampPath.angle);
      ctx.translate(-frontX, -(y + carH / 2));
    }

    ctx.fillStyle = d.crashed
      ? "#ff7a00"
      : (heatmapMode ? speedColor(d) : COLORS[d.archetype]);
    ctx.beginPath();
    ctx.roundRect(x, y, carW, carH, 4);
    ctx.fill();

    if (d.archetype === "emergency" && !d.crashed) {
      const phase = Math.floor(simulation.time * 6) % 2;
      ctx.fillStyle = phase ? "#ff4d4f" : "#38bdf8";
      ctx.fillRect(x + carW * 0.4, y + 2, Math.max(3, carW * 0.2), carH / 2 - 2);
      ctx.fillStyle = phase ? "#38bdf8" : "#ff4d4f";
      ctx.fillRect(x + carW * 0.4, y + carH / 2, Math.max(3, carW * 0.2), carH / 2 - 2);
    }

    if (d.archetype === "truck") {
      ctx.strokeStyle = "rgba(20, 25, 30, 0.7)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(frontX - Math.min(carW * 0.3, carH * 0.5), y + 2);
      ctx.lineTo(frontX - Math.min(carW * 0.3, carH * 0.5), y + carH - 2);
      ctx.stroke();
    }

    if (d.crashed && Math.floor(simulation.time * 6) % 2 === 0) {
      ctx.fillStyle = "#ffe58f";
      ctx.fillRect(x - 1, y - 1, 4, 4);
      ctx.fillRect(x - 1, y + carH - 3, 4, 4);
      ctx.fillRect(frontX - 3, y - 1, 4, 4);
      ctx.fillRect(frontX - 3, y + carH - 3, 4, 4);
    }

    if (!d.crashed && (d.yieldTimer > 0 || d.exiting) && Math.floor(simulation.time * 8) % 2 === 0) {
      ctx.fillStyle = "#ffd666";
      ctx.fillRect(frontX - 4, y + carH - 3, 4, 4);
      ctx.fillRect(x, y + carH - 3, 4, 4);
    }

    if (d.id === selectedId) {
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2;
      ctx.strokeRect(x - 2, y - 2, carW + 4, carH + 4);
    }

    if (!d.crashed && (d.accel < -2.0 || d.brakeTapTimer > 0)) {
      ctx.fillStyle = "#ff1f1f";
      ctx.fillRect(x - 2, y + 2, 3, 5);
      ctx.fillRect(x - 2, y + carH - 7, 3, 5);
    }
    ctx.restore();
  }
}

function updateCameraAndStats() {
  const target = getSelectedCar();
  if (target) {
    if (followCamera) {
      cameraS = target.position - viewSpan * 0.35;
      clampCamera();
    }
    const stateText = target.crashed
      ? "CRASHED"
      : (target.exiting ? "EXITING" : (target.merging ? "MERGING" : `${Math.round(target.speed * 3.6)} km/h`));
    ui.followInfo.textContent = `Selected #${target.id} (${target.archetype === "emergency" ? target.emergencyType : target.archetype}, ${stateText})`;
    syncInspector();
  } else if (selectedId !== null) {
    selectedId = null;
    followCamera = false;
    syncInspector();
    ui.followInfo.textContent = "Click any car to inspect & follow";
  }

  const activeCrashes = simulation.vehicles.filter((vehicle) => vehicle.crashed).length;
  const avgKmh = simulation.vehicles.length
    ? Math.round((simulation.vehicles.reduce((sum, vehicle) => sum + vehicle.speed, 0) / simulation.vehicles.length) * 3.6)
    : 0;
  ui.stats.textContent = `Cars: ${simulation.vehicles.length} | Avg: ${avgKmh} km/h | Crashes: ${simulation.crashCount} (${activeCrashes} active) | Exited: ${simulation.exitedCount}`;

  const windowSec = Math.max(1, Math.min(60, simulation.time));
  const carsPerHour = Math.round((simulation.completedTimes.length / windowSec) * 3600);
  const avgDelay = simulation.completedCount > 0
    ? (simulation.completedDelaySum / simulation.completedCount)
    : (simulation.vehicles.length ? simulation.vehicles.reduce((sum, vehicle) => sum + vehicle.delaySec, 0) / simulation.vehicles.length : 0);
  ui.flowStats.textContent = `Throughput: ${carsPerHour} cars/h | Avg Delay: ${avgDelay.toFixed(1)} s/driver`;
  const { completedCount, completedTripStats } = simulation;
  ui.tripStats.textContent = completedCount > 0
    ? `Completed trips: ${completedCount} | Average trip speed: ${(completedTripStats.avgSpeedSum / completedCount * 3.6).toFixed(1)} km/h | Average max speed: ${(completedTripStats.maxSpeedSum / completedCount * 3.6).toFixed(1)} km/h | Average trip time: ${(completedTripStats.timeSum / completedCount).toFixed(1)} s | Average stopped: ${(completedTripStats.stoppedSum / completedCount).toFixed(1)} s`
    : "Completed trips: 0 | Average trip speed: — | Average max speed: — | Average trip time: — | Average stopped: —";
}

simulation.prefillHighway(PREFILL_COUNT);

const phoneScreen = window.matchMedia("(max-width: 600px) and (pointer: coarse), (max-height: 500px) and (pointer: coarse)");
phoneScreen.addEventListener("change", resize);
let last = performance.now();
let accum = 0;
function loop(now) {
  const frameDt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (phoneScreen.matches) {
    requestAnimationFrame(loop);
    return;
  }
  if (!paused) {
    accum += frameDt;
    while (accum >= DT) {
      simulation.step(DT);
      accum -= DT;
    }
  }
  updateCameraAndStats();
  drawMinimap();
  drawRoad();
  threeFollowView.update(frameDt);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

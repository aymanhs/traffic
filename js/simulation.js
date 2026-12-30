function kmh(v) {
  return v / 3.6;
}

function blocksLane(otherLane, myLane) {
  return Math.abs(otherLane - myLane) < 0.78;
}

function laneOverlapDistance(a, b) {
  if (a.isHazard || b.isHazard) return 0.78;
  if ((a.archetype === "flusher" || b.archetype === "flusher" ||
       a.archetype === "emergency" || b.archetype === "emergency") &&
      a.archetype !== "straddler" && b.archetype !== "straddler") {
    return a.archetype === "truck" || b.archetype === "truck" ? 0.55 : 0.45;
  }
  return 0.78;
}

function speedColor(c) {
  if (c.crashed) return "#ff7a00";
  const k = c.speed * 3.6;
  if (k >= 95) return "#38d996";
  if (k >= 55) return "#f5c542";
  return "#ff4d4f";
}

class RoadHazard {
  static nextId = 1;

  constructor(type, start, end, lane) {
    this.id = RoadHazard.nextId++;
    this.type = type;
    this.start = Math.min(start, end);
    this.end = Math.max(start, end);
    this.lane = lane;
    this.isHazard = true;
    this.crashed = true;
    this.speed = 0;
  }

  get position() { return this.end; }
  get footprint() { return this.end - this.start; }
}

class TrafficSimulation {
  constructor(controls) {
    this.controls = controls;
    this.time = 0;
    this.spawnAccum = 0;
    this.idealTraffic = false;
    this.entrySettings = [
      { averageSpeed: 100, maxSpeed: 150 },
      ...ON_RAMPS.map(() => ({ rate: 0.125, averageSpeed: 72, maxSpeed: 100 }))
    ];
    this.exitSettings = EXITS.map(() => ({ averageSpeed: 42, maxSpeed: 80 }));
    this.destinationWeights = [...EXITS.map(() => 10), 100 - EXITS.length * 10];
    this.entryAccums = ON_RAMPS.map(() => 0);
    this.clearRoad();
  }

  assignDestination(vehicle, entryPosition = vehicle.position) {
    const choices = EXITS.map((exit, index) => ({ position: exit.position, weight: this.destinationWeights[index] }))
      .filter((exit) => exit.position > entryPosition + 220);
    choices.push({ position: null, weight: this.destinationWeights[EXITS.length] });
    const total = choices.reduce((sum, choice) => sum + choice.weight, 0);
    vehicle.targetExitS = null;
    vehicle.exitSpeed = undefined;
    vehicle.exitMaxSpeed = undefined;
    if (total === 0) return;
    let roll = Math.random() * total;
    for (const choice of choices) {
      roll -= choice.weight;
      if (roll < 0) {
        vehicle.targetExitS = choice.position;
        if (choice.position !== null) {
          const settings = this.exitSettings[EXITS.findIndex((exit) => exit.position === choice.position)];
          vehicle.exitSpeed = kmh(settings.averageSpeed);
          vehicle.exitMaxSpeed = kmh(settings.maxSpeed);
        }
        return;
      }
    }
  }

  addTrafficVehicle(vehicle, entryPosition = vehicle.position) {
    this.assignDestination(vehicle, entryPosition);
    this.vehicles.push(vehicle);
  }

  addRoute(exiting, position) {
    if (!Number.isFinite(position) || position < RAMP_LENGTH || position > ROAD_LENGTH - RAMP_LENGTH ||
        [...EXITS, ...ON_RAMPS].some((route) => Math.abs(route.position - position) < RAMP_LENGTH)) return false;
    const routes = exiting ? EXITS : ON_RAMPS;
    const index = routes.findIndex((route) => route.position > position);
    const insertAt = index === -1 ? routes.length : index;
    routes.splice(insertAt, 0, { position, label: `${exiting ? "EXIT" : "ON-RAMP"} ${position / 1000} km` });
    if (exiting) {
      this.exitSettings.splice(insertAt, 0, { averageSpeed: 42, maxSpeed: 80 });
      this.destinationWeights.splice(insertAt, 0, 10);
    } else {
      this.entrySettings.splice(insertAt + 1, 0, { rate: 0.125, averageSpeed: 72, maxSpeed: 100 });
      this.entryAccums.splice(insertAt, 0, 0);
    }
    return true;
  }

  removeRoute(exiting, index) {
    const routes = exiting ? EXITS : ON_RAMPS;
    if (!Number.isInteger(index) || index < 0 || index >= routes.length) return false;
    const [route] = routes.splice(index, 1);
    if (exiting) {
      this.exitSettings.splice(index, 1);
      const [weight] = this.destinationWeights.splice(index, 1);
      this.destinationWeights[EXITS.length] += weight;
      for (const car of this.vehicles) {
        if (!car.exiting && car.targetExitS === route.position) {
          car.targetExitS = null;
          car.exitSpeed = car.exitMaxSpeed = undefined;
        }
      }
    } else {
      this.entrySettings.splice(index + 1, 1);
      this.entryAccums.splice(index, 1);
    }
    return true;
  }

  clearRoad() {
    this.vehicles = [];
    this.hazards = [];
    this.crashCount = 0;
    this.exitedCount = 0;
    this.completedTimes = [];
    this.completedDelaySum = 0;
    this.completedCount = 0;
    this.completedTripStats = { avgSpeedSum: 0, maxSpeedSum: 0, timeSum: 0, stoppedSum: 0 };
  }

  pickArchetype() {
    if (Math.random() < Number(this.controls.trucks.value) / 100) return "truck";
    if (this.idealTraffic) return "normal";
    const weights = [
      ["middleCamper", Number(this.controls.campers.value)],
      ["flusher", Number(this.controls.flushers.value)],
      ["distracted", Number(this.controls.brakers.value)],
      ["lateExiter", Number(this.controls.exiters.value)],
      ["straddler", Number(this.controls.straddlers.value)]
    ];
    const roll = Math.random() * 100;
    let acc = 0;
    for (const [type, w] of weights) {
      acc += w;
      if (roll < acc) return type;
    }
    return "normal";
  }

  hasClearanceAt(position, lane, minGap) {
    if (!this.hasHazardClearance(position, lane, minGap)) return false;
    for (const c of this.vehicles) {
      if (Math.abs(c.position - position) < minGap && blocksLane(c.lane, lane)) {
        return false;
      }
    }
    return true;
  }

  hasHazardClearance(position, lane, minGap) {
    return this.hazards.every((hazard) =>
      !blocksLane(hazard.lane, lane) || position < hazard.start - minGap || position > hazard.end + minGap
    );
  }

  vehicleInHazardArea(vehicle, start, end, lane) {
    return blocksLane(vehicle.lane, lane) &&
      vehicle.position >= start - 5 && vehicle.position - vehicle.footprint <= end + 5;
  }

  isHazardAreaOccupied(start, end, lane) {
    return this.vehicles.some((vehicle) => this.vehicleInHazardArea(vehicle, start, end, lane));
  }

  addHazard(type, start, end, lane) {
    const hazard = new RoadHazard(type, start, end, lane);
    if (type === "closure") {
      this.vehicles = this.vehicles.filter((vehicle) =>
        !this.vehicleInHazardArea(vehicle, hazard.start, hazard.end, lane));
    } else if (this.isHazardAreaOccupied(hazard.start, hazard.end, lane)) {
      return false;
    }
    this.hazards.push(hazard);
    return true;
  }

  resizeClosure(id, start, end) {
    const hazard = this.hazards.find((item) => item.id === id && item.type === "closure");
    if (!hazard || !Number.isFinite(start) || !Number.isFinite(end) ||
        start < 0 || end > ROAD_LENGTH || end - start < 10) return false;
    this.vehicles = this.vehicles.filter((vehicle) =>
      !(start < hazard.start && this.vehicleInHazardArea(vehicle, start, hazard.start, hazard.lane)) &&
      !(end > hazard.end && this.vehicleInHazardArea(vehicle, hazard.end, end, hazard.lane)));
    hazard.start = start;
    hazard.end = end;
    return true;
  }

  spawnMainCar() {
    const archetype = this.pickArchetype();
    const spawnLane = archetype === "truck" ? 0 : archetype === "flusher" ? 2 : Math.floor(Math.random() * 3);
    if (!this.hasClearanceAt(0, spawnLane, 30)) return;
    const vehicle = Vehicle.create(0, archetype, spawnLane, false, this.idealTraffic);
    vehicle.setSpeed(kmh(Math.min(this.entrySettings[0].averageSpeed, this.entrySettings[0].maxSpeed)));
    vehicle.trip.maxSpeed = vehicle.speed;
    this.addTrafficVehicle(vehicle);
  }

  spawnOnRampCar(rampIndex = Math.floor(Math.random() * ON_RAMPS.length)) {
    if (ON_RAMPS.length === 0) return;
    const ramp = ON_RAMPS[rampIndex];
    if (!this.hasClearanceAt(ramp.position, 0, 26)) return;
    if (!this.hasHazardClearance(ramp.position - RAMP_LENGTH * 0.65, 0, 26)) return;
    const archetype = this.pickArchetype();
    const safeArch = archetype === "flusher" ? "normal" : archetype;
    const vehicle = Vehicle.create(ramp.position - RAMP_LENGTH * 0.65, safeArch, 0, true, this.idealTraffic);
    const settings = this.entrySettings[rampIndex + 1];
    vehicle.entrySpeed = kmh(settings.averageSpeed);
    vehicle.entryMaxSpeed = kmh(settings.maxSpeed);
    vehicle.setSpeed(Math.min(vehicle.entrySpeed, vehicle.entryMaxSpeed));
    vehicle.trip.maxSpeed = vehicle.speed;
    this.addTrafficVehicle(vehicle, ramp.position);
  }

  prefillHighway(count) {
    this.vehicles = this.vehicles.filter((car) => car.crashed);
    if (this.vehicles.length === 0) this.crashCount = 0;
    let placed = 0;
    if (this.idealTraffic) {
      for (let lane = 0; lane < 3; lane++) {
        const laneCount = Math.max(0, Math.ceil((count - lane) / 3));
        if (laneCount === 0) continue;
        const spacing = (ROAD_LENGTH - 180) / laneCount;
        const truckCount = lane === 0 ? Math.min(laneCount, Math.round(count * Number(this.controls.trucks.value) / 100)) : 0;
        for (let i = 0; i < laneCount; i++) {
          const position = 60 + (i + (lane + 1) / 4) * spacing + (Math.random() - 0.5) * Math.min(3, spacing * 0.04);
          if (!this.hasClearanceAt(position, lane, 36)) continue;
          const truck = Math.floor((i + 1) * truckCount / laneCount) > Math.floor(i * truckCount / laneCount);
          this.addTrafficVehicle(Vehicle.create(position, truck ? "truck" : "normal", lane, false, true));
          placed++;
        }
      }
      this.vehicles.sort((a, b) => b.position - a.position);
      return placed;
    }
    let attempts = 0;
    while (placed < count && attempts < count * 8) {
      attempts++;
      const archetype = this.pickArchetype();
      const lane =
        archetype === "middleCamper"
          ? 1
          : archetype === "truck"
            ? 0
            : archetype === "straddler"
              ? 1.5
              : archetype === "flusher"
                ? 2
                : Math.floor(Math.random() * 3);
      const position = 60 + Math.random() * (ROAD_LENGTH - 180);
      if (!this.hasClearanceAt(position, lane, 36)) continue;
      this.addTrafficVehicle(Vehicle.create(position, archetype, lane, false));
      placed++;
    }
    this.vehicles.sort((a, b) => b.position - a.position);
    return placed;
  }

  findLeader(index, laneOverride = null) {
    const me = this.vehicles[index];
    const lane = laneOverride === null ? me.lane : laneOverride;
    let leader = null;
    for (let j = index - 1; j >= 0; j--) {
      const other = this.vehicles[j];
      if (other.exiting || (other.merging && other.mergeProgress < 0.7)) continue;
      if (Math.abs(other.lane - lane) < laneOverlapDistance(me, other)) {
        leader = other;
        break;
      }
    }
    for (const hazard of this.hazards) {
      if (hazard.end < me.position || Math.abs(hazard.lane - lane) >= laneOverlapDistance(me, hazard)) continue;
      if (!leader || hazard.start < leader.position - leader.footprint) leader = hazard;
    }
    return leader;
  }

  findObstacleAhead(index, lane, distance, includeStoppedTraffic = true) {
    const vehicle = this.vehicles[index];
    let obstacle = null;
    let closestGap = distance;
    for (let j = index - 1; j >= 0; j--) {
      const other = this.vehicles[j];
      if (other.position - vehicle.position > distance + MAX_TRUCK_LENGTH * CAR_DRAW_SCALE) break;
      if (other.exiting || (other.merging && other.mergeProgress < 0.7) ||
          (!other.crashed && (!includeStoppedTraffic || other.speed > kmh(10))) ||
          Math.abs(other.lane - lane) >= laneOverlapDistance(vehicle, other)) continue;
      const gap = other.position - other.footprint - vehicle.position;
      if (gap < closestGap) {
        obstacle = other;
        closestGap = gap;
      }
    }
    for (const hazard of this.hazards) {
      if (hazard.end < vehicle.position || Math.abs(hazard.lane - lane) >= laneOverlapDistance(vehicle, hazard)) continue;
      const gap = hazard.start - vehicle.position;
      if (gap < closestGap) {
        obstacle = hazard;
        closestGap = gap;
      }
    }
    return obstacle;
  }

  hasHazardSweepSpace(vehicle, targetLane) {
    const minLane = Math.min(vehicle.lane, targetLane);
    const maxLane = Math.max(vehicle.lane, targetLane);
    for (const hazard of this.hazards) {
      if (hazard.lane <= minLane - 0.78 || hazard.lane >= maxLane + 0.78) continue;
      if (blocksLane(vehicle.lane, hazard.lane) && !blocksLane(targetLane, hazard.lane)) continue;
      if (vehicle.position + 5.5 + vehicle.speed * 2 >= hazard.start &&
          vehicle.position - vehicle.footprint - 6.5 <= hazard.end) return false;
    }
    return true;
  }

  hasSweepSpace(index, targetLane, urgent, leavingObstacle = null) {
    const me = this.vehicles[index];
    if (!this.hasHazardSweepSpace(me, targetLane)) return false;
    const minLane = Math.min(me.lane, targetLane);
    const maxLane = Math.max(me.lane, targetLane);
    const minFront = urgent ? 2.5 : 5.5;
    const minRear = urgent ? 2.5 : 6.5;
    const myBody = me.footprint;

    for (let j = index - 1; j >= 0; j--) {
      const other = this.vehicles[j];
      if (other.exiting || (other.merging && other.mergeProgress < 0.7)) continue;
      if (other.position - me.position > Math.max(30, MAX_TRUCK_LENGTH * CAR_DRAW_SCALE + minFront + me.speed * 2)) break;
      const overlap = laneOverlapDistance(me, other);
      if (other === leavingObstacle && Math.abs(other.lane - targetLane) >= overlap) continue;
      const overlapsSweep = other.lane > minLane - overlap && other.lane < maxLane + overlap;
      if (!overlapsSweep) continue;
      const gap = other.position - other.footprint - me.position;
      // Reserve two seconds of closing distance during a lane change.
      const requiredGap = minFront + Math.max(0, me.speed - other.speed) * 2;
      if (gap < requiredGap) return false;
    }

    for (let j = index + 1; j < this.vehicles.length; j++) {
      const other = this.vehicles[j];
      if (other.exiting || (other.merging && other.mergeProgress < 0.7)) continue;
      if (me.position - other.position > Math.max(30, myBody + minRear + kmh(160) * 2)) break;
      const overlap = laneOverlapDistance(me, other);
      const overlapsSweep = other.lane > minLane - overlap && other.lane < maxLane + overlap;
      if (!overlapsSweep) continue;
      const gap = me.position - myBody - other.position;
      const requiredGap = minRear + Math.max(0, other.speed - me.speed) * 2;
      if (gap < requiredGap) return false;
    }

    return true;
  }

  requestCourtesy(index, targetLane, urgent) {
    const vehicle = this.vehicles[index];
    if (!this.hasHazardSweepSpace(vehicle, targetLane)) return false;
    for (let j = index + 1; j < this.vehicles.length; j++) {
      const follower = this.vehicles[j];
      if (follower.crashed || follower.exiting || follower.merging) continue;
      const overlap = laneOverlapDistance(vehicle, follower);
      if (Math.abs(follower.lane - targetLane) >= overlap ||
          (!vehicle.merging && Math.abs(follower.lane - vehicle.lane) < overlap)) continue;
      const gap = vehicle.position - vehicle.footprint - follower.position;
      const requiredGap = Math.max(
        (urgent ? 2.5 : 6.5) + Math.max(0, follower.speed - vehicle.speed) * 2,
        2.8 + follower.speed * follower.headway
      );
      if (gap >= requiredGap) continue;

      let request = follower.courtesyRequest;
      if (request && this.time - request.lastSeen <= 1 && request.vehicle !== vehicle) return true;
      if (!request || this.time - request.lastSeen > 1 || request.vehicle !== vehicle) {
        request = {
          vehicle,
          accepted: follower.courtesy === 100 || (follower.courtesy > 0 && Math.random() * 100 < follower.courtesy),
          lastSeen: this.time
        };
        follower.courtesyRequest = request;
      }
      if (gap < (urgent ? 2.5 : 6.5) && vehicle.speed < kmh(1) && follower.speed < kmh(1)) {
        request.tooCloseToYield = true;
      }
      request.lastSeen = this.time;
      return true;
    }
    return false;
  }

  nearActiveCrash(s, crashes) {
    for (const w of crashes) {
      if (Math.abs(s - w.position) < RUBBERNECK_RADIUS) return true;
    }
    return false;
  }

  triggerCrash(rear, front) {
    const newlyCrashed = !rear.crashed || !front.crashed;
    rear.crashInCollision();
    front.crashInCollision();
    rear.position = Math.min(rear.position, front.position - front.footprint - 0.3);
    if (newlyCrashed) this.crashCount++;
  }

  recordTripCompletion(vehicle) {
    this.completedTimes.push(this.time);
    this.completedDelaySum += vehicle.delaySec;
    this.completedTripStats.avgSpeedSum += vehicle.trip.averageSpeed ?? 0;
    this.completedTripStats.maxSpeedSum += vehicle.trip.maxSpeed;
    this.completedTripStats.timeSum += vehicle.trip.time;
    this.completedTripStats.stoppedSum += vehicle.trip.stoppedTime;
    this.completedCount++;
  }

  step(dt) {
    this.time += dt;
    this.spawnAccum += Number(this.controls.spawnRate.value) * dt;
    while (this.spawnAccum >= 1) {
      this.spawnAccum -= 1;
      this.spawnMainCar();
    }
    this.entryAccums.forEach((accum, index) => {
      accum += this.entrySettings[index + 1].rate * dt;
      while (accum >= 1) {
        accum -= 1;
        this.spawnOnRampCar(index);
      }
      this.entryAccums[index] = accum;
    });

    const startPositions = new Map(this.vehicles.map((car) => [car.id, car.position]));
    this.vehicles.sort((a, b) => b.position - a.position);
    const activeCrashes = [];
    for (const c of this.vehicles) {
      c.flashing = false;
      if (c.crashed) activeCrashes.push(c);
    }

    const emergencyVehicles = this.vehicles.filter((c) => c.archetype === "emergency" && !c.crashed);
    for (let index = 0; index < this.vehicles.length; index++) {
      this.updateVehicle(index, dt, activeCrashes, emergencyVehicles);
    }

    for (const vehicle of this.vehicles) {
      vehicle.advancePosition(dt);
      if (!vehicle.exiting && vehicle.targetExitS !== null && vehicle.position > vehicle.targetExitS - 25) {
        vehicle.position = Math.max(startPositions.get(vehicle.id), vehicle.targetExitS - 25);
        vehicle.speed = 0;
      }
    }
    this.resolveCollisions();
    this.updateTrips(dt, startPositions);
  }

  updateVehicle(index, dt, activeCrashes, emergencyVehicles) {
    const vehicle = this.vehicles[index];

    if (vehicle.merging) this.requestCourtesy(index, 0, false);
    if (vehicle.advanceSpecialState(dt)) return;

    const leader = this.findLeader(index);
    const gap = leader ? (leader.position - leader.footprint - vehicle.position) : Infinity;
    const safeGap = this.updateDrivingSpeed(vehicle, leader, gap, dt, activeCrashes);
    this.chooseLane(index, leader, gap, safeGap, emergencyVehicles);
  }

  updateDrivingSpeed(vehicle, leader, gap, dt, activeCrashes) {
    const leaderSpeed = leader ? leader.speed : vehicle.cruiseSpeed;

    let targetSpeed = vehicle.cruiseSpeed;
    if (vehicle.targetExitS !== null && Math.abs(vehicle.lane) > 0.01) {
      targetSpeed = Math.min(targetSpeed, Math.sqrt(2 * 4.5 * Math.max(0, vehicle.targetExitS - vehicle.position - 28)));
    }

    if (activeCrashes.length > 0 && this.nearActiveCrash(vehicle.position, activeCrashes)) {
      targetSpeed = Math.min(targetSpeed, kmh(52));
    }

    if (vehicle.brakeTapTimer > 0) {
      vehicle.brakeTapTimer = Math.max(0, vehicle.brakeTapTimer - dt);
      targetSpeed *= 0.52;
    } else if (vehicle.archetype === "distracted" && vehicle.position > 250 && Math.random() < 0.06 * dt) {
      vehicle.brakeTapTimer = 0.65 + Math.random() * 0.7;
    }

    const lateReaction =
      vehicle.archetype === "distracted" &&
      vehicle.position > 300 &&
      leader &&
      leader.speed < 4 &&
      gap > 22 &&
      gap < 48;

    const safeGap = 2.8 + vehicle.speed * vehicle.headway;
    const request = vehicle.courtesyRequest;
    if (request) {
      const other = request.vehicle;
      if (this.time - request.lastSeen > 1 || !this.vehicles.includes(other) ||
          other.crashed || other.exiting || other.position <= vehicle.position) {
        vehicle.courtesyRequest = null;
      } else if (request.accepted && !request.tooCloseToYield) {
        const mergeGap = other.position - other.footprint - vehicle.position;
        const mergeSpeed = other.speed + (mergeGap - safeGap) * 0.95;
        targetSpeed = Math.min(targetSpeed, Math.max(0, vehicle.speed - 2 / 1.55, mergeSpeed));
      }
    }
    if (!lateReaction && gap < safeGap * 2.4) {
      const matchSpeed = leaderSpeed + (gap - safeGap) * 0.95;
      targetSpeed = Math.min(targetSpeed, Math.max(0, matchSpeed));
    }
    if (leader && !lateReaction) {
      const brakingDistance = Math.max(0, gap - 2.8 - vehicle.speed * 0.6);
      const safeSpeed = Math.sqrt(leaderSpeed * leaderSpeed + 2 * 4.5 * brakingDistance);
      targetSpeed = Math.min(targetSpeed, safeSpeed);
    }

    const requestedAcceleration = (targetSpeed - vehicle.speed) * 1.55;
    vehicle.accel = Math.max(-9.5, Math.min(2.7, requestedAcceleration));
    vehicle.speed = Math.max(0, vehicle.speed + vehicle.accel * dt);

    if (vehicle.cruiseSpeed > 0.5 && vehicle.speed < vehicle.cruiseSpeed) {
      vehicle.delaySec += (1 - vehicle.speed / vehicle.cruiseSpeed) * dt;
    }

    if (leader && !leader.crashed && vehicle.archetype === "flusher" && gap < 75 && leader.speed < vehicle.cruiseSpeed - 1.5) {
      vehicle.flashing = true;
      leader.yieldTimer = 3.5;
      if (leader.yieldLane === null) {
        leader.yieldLane = Math.max(0, Math.round(leader.lane) - 1);
      }
    }

    if (vehicle.yieldTimer > 0) {
      vehicle.yieldTimer = Math.max(0, vehicle.yieldTimer - dt);
      if (vehicle.yieldTimer === 0) {
        vehicle.yieldLane = null;
      }
    }
    if (vehicle.wakeTimer > 0) {
      vehicle.wakeTimer = Math.max(0, vehicle.wakeTimer - dt);
    }

    return safeGap;
  }

  chooseLane(index, leader, gap, safeGap, emergencyVehicles) {
    const vehicle = this.vehicles[index];
    const lookAhead = Number(this.controls.lookAhead.value);
    const distanceToExit = vehicle.targetExitS === null ? Infinity : vehicle.targetExitS - vehicle.position;
    const routing = distanceToExit >= 0 && distanceToExit < (vehicle.archetype === "lateExiter" ? 165 : 500);
    const exitObstacle = routing && this.findObstacleAhead(index, 0, Math.min(lookAhead, Math.max(0, distanceToExit - 25)), false);
    if (routing && !exitObstacle) {
      if (Math.abs(vehicle.lane) <= 0.01 && distanceToExit <= 25) {
        const settings = this.exitSettings[EXITS.findIndex((exit) => exit.position === vehicle.targetExitS)];
        vehicle.exiting = true;
        vehicle.lane = vehicle.targetLane = 0;
        vehicle.exitStartS = vehicle.targetExitS - 25;
        vehicle.exitProgress = 0;
        vehicle.exitSpeed ??= kmh(settings.averageSpeed);
        vehicle.exitMaxSpeed ??= kmh(settings.maxSpeed);
        vehicle.speed = Math.min(vehicle.speed, vehicle.exitMaxSpeed);
        return;
      }
      const desired = Math.max(0, Math.ceil(vehicle.lane) - 1);
      this.requestCourtesy(index, desired, true);
      vehicle.targetLane = this.hasSweepSpace(index, desired, true) ? desired : vehicle.lane;
      return;
    }
    let avoidance = vehicle.avoidance;
    if (avoidance) {
      const obstacle = avoidance.obstacle;
      const stillPresent = obstacle.isHazard ? this.hazards.includes(obstacle) : this.vehicles.includes(obstacle);
      if (!stillPresent || obstacle.exiting || (!obstacle.isHazard && !obstacle.crashed && obstacle.speed > kmh(10)) ||
          Math.abs(obstacle.lane - avoidance.lane) >= 0.78 ||
          vehicle.position - vehicle.footprint > obstacle.position + 5) {
        vehicle.avoidance = avoidance = null;
      }
    }
    if (avoidance && !this.findObstacleAhead(index, avoidance.targetLane, lookAhead)) {
      if (this.hasSweepSpace(index, avoidance.targetLane, true, avoidance.obstacle)) {
        this.requestCourtesy(index, avoidance.targetLane, true);
        vehicle.targetLane = avoidance.targetLane;
      } else {
        this.requestCourtesy(index, avoidance.targetLane, true);
        vehicle.targetLane = vehicle.lane;
      }
      return;
    }
    const obstacle = this.findObstacleAhead(index, vehicle.lane, lookAhead);
    if (obstacle) {
      const alternatives = [0, 1, 2]
        .filter((lane) => Math.abs(lane - vehicle.lane) <= 1.01 && !blocksLane(lane, obstacle.lane))
        .sort((a, b) => Math.abs(a - vehicle.lane) - Math.abs(b - vehicle.lane) ||
          Math.abs(a - vehicle.preferredLane) - Math.abs(b - vehicle.preferredLane));
      const next = alternatives.find((lane) =>
        !this.findObstacleAhead(index, lane, lookAhead) && this.hasSweepSpace(index, lane, true, obstacle));
      if (next !== undefined) {
        this.requestCourtesy(index, next, true);
      } else {
        alternatives.some((lane) =>
          !this.findObstacleAhead(index, lane, lookAhead) && this.requestCourtesy(index, lane, true));
      }
      vehicle.avoidance = next === undefined ? null : { obstacle, lane: obstacle.lane, targetLane: next };
      vehicle.targetLane = next ?? vehicle.lane;
      return;
    }
    vehicle.avoidance = null;
    const blocked = leader !== null && gap < safeGap * 1.6 && (leader.crashed || leader.speed < vehicle.cruiseSpeed - 2);
    if (vehicle.passing) {
      const { leader: passed, lane, targetLane } = vehicle.passing;
      if (!this.vehicles.includes(passed) || passed.exiting ||
          !blocksLane(passed.lane, lane) || vehicle.targetLane !== targetLane ||
          vehicle.position - vehicle.footprint > passed.position + safeGap ||
          passed.position - passed.footprint - vehicle.position > safeGap * 2.4) {
        vehicle.passing = null;
      }
    }
    let desired = vehicle.targetLane;
    let urgent = false;

    const approachingEmergency = vehicle.archetype !== "emergency" && emergencyVehicles.find((emergency) =>
      emergency.position < vehicle.position && vehicle.position - emergency.position < 120 && Math.abs(emergency.lane - vehicle.lane) < 1.1
    );
    if (approachingEmergency) {
      desired = approachingEmergency.lane >= 1.5 ? 1
        : approachingEmergency.lane <= 0.5 ? 1
        : vehicle.lane >= approachingEmergency.lane ? 2 : 0;
      urgent = true;
    } else if (vehicle.archetype === "straddler") {
      if (vehicle.yieldTimer > 0) vehicle.wakeTimer = 3.0;
      desired = vehicle.wakeTimer > 0
        ? 1.0
        : 1.45 + 0.14 * Math.sin(this.time * 0.22 + vehicle.seed);
    } else if (vehicle.yieldTimer > 0 && vehicle.yieldLane !== null) {
      desired = vehicle.yieldLane;
      urgent = true;
    } else if (leader && leader.crashed && gap < 70 && vehicle.archetype !== "flusher" && vehicle.archetype !== "emergency") {
      const cur = Math.round(vehicle.lane);
      desired = cur > 0 ? cur - 1 : 1;
      urgent = true;
    } else if (vehicle.archetype === "middleCamper") {
      desired = 1;
    } else if (vehicle.archetype === "truck" && Math.abs(vehicle.lane - vehicle.preferredLane) > 0.01) {
      desired = vehicle.lane > vehicle.preferredLane
        ? Math.max(vehicle.preferredLane, Math.ceil(vehicle.lane) - 1)
        : Math.min(vehicle.preferredLane, Math.floor(vehicle.lane) + 1);
    } else if (vehicle.archetype === "flusher" || vehicle.archetype === "emergency") {
      // Finish the current maneuver before choosing another lane.
      if (Math.abs(vehicle.targetLane - vehicle.lane) > 0.01) {
        desired = vehicle.targetLane;
      } else if (blocked) {
        const divider = vehicle.lane >= 1 ? 1.5 : 0.5;
        if (Math.abs(vehicle.lane - divider) > 0.01 && this.hasSweepSpace(index, divider, true)) {
          desired = divider;
          vehicle.filterLeaderId = leader.id;
          urgent = true;
        } else if (Math.abs(vehicle.lane - divider) <= 0.01) {
          const adjacent = [Math.ceil(divider), Math.floor(divider)];
          desired = adjacent.find((lane) => this.hasSweepSpace(index, lane, true)) ?? divider;
          if (desired !== divider) vehicle.filterLeaderId = null;
          urgent = true;
        }
      } else {
        const filterLeader = this.vehicles.find((car) => car.id === vehicle.filterLeaderId && !car.exiting);
        if (filterLeader && vehicle.position - vehicle.footprint <= filterLeader.position + 5) {
          desired = vehicle.targetLane;
        } else {
          vehicle.filterLeaderId = null;
          desired = vehicle.preferredLane;
        }
      }
    } else if (Math.abs(vehicle.targetLane - vehicle.lane) > 0.01) {
      desired = vehicle.targetLane;
    } else if (vehicle.archetype === "normal" && vehicle.passing) {
      desired = vehicle.targetLane;
    } else if (blocked) {
      if (Math.round(vehicle.lane) < 2) {
        desired = Math.min(2, Math.round(vehicle.lane) + 1);
      }
    } else {
      const difference = vehicle.preferredLane - vehicle.lane;
      desired = vehicle.lane + Math.sign(difference) * Math.min(1, Math.abs(difference));
    }

    if (Math.abs(desired - vehicle.lane) > 0.01) {
      if (vehicle.archetype === "straddler"
        ? this.hasHazardSweepSpace(vehicle, desired)
        : this.hasSweepSpace(index, desired, urgent)) {
        this.requestCourtesy(index, desired, urgent);
        if (vehicle.archetype === "normal" && blocked && !urgent && !vehicle.passing &&
            desired > vehicle.lane && Math.abs(desired - vehicle.targetLane) > 0.01) {
          vehicle.passing = { leader, lane: Math.round(vehicle.lane), targetLane: desired };
        }
        vehicle.targetLane = desired;
      } else {
        this.requestCourtesy(index, desired, urgent);
        if (approachingEmergency || (vehicle.yieldTimer > 0 && vehicle.yieldLane !== null)) {
          vehicle.targetLane = vehicle.lane;
        }
      }
    }
  }

  resolveCollisions() {
    this.vehicles.sort((a, b) => b.position - a.position);
    for (let i = 0; i < this.vehicles.length; i++) {
      const rear = this.vehicles[i];
      if (rear.exiting || (rear.merging && rear.mergeProgress < 0.7) || rear.crashed) continue;
      const leader = this.findLeader(i);
      if (!leader) continue;
      if (rear.merging && !leader.isHazard) continue;
      const maxRearS = leader.position - leader.footprint - 0.3;
      if (rear.position > maxRearS) {
        const closingSpeed = rear.speed - leader.speed;
        rear.position = maxRearS;
        if (leader.isHazard && closingSpeed > 7.5) {
          rear.crashInCollision();
          this.crashCount++;
        } else if (!leader.isHazard && !rear.crashed && rear.position > 250 && (closingSpeed > 11.0 || (leader.crashed && closingSpeed > 7.5))) {
          this.triggerCrash(rear, leader);
        } else {
          rear.speed = Math.min(rear.speed, leader.speed);
        }
      }
    }
  }

  updateTrips(dt, startPositions) {
    const kept = [];
    for (const vehicle of this.vehicles) {
      vehicle.trip.recordStep(dt, vehicle.position - startPositions.get(vehicle.id), vehicle.speed);
      if (vehicle.crashed) {
        kept.push(vehicle);
        continue;
      }
      if (vehicle.exiting && vehicle.exitProgress >= 1.05) {
        this.exitedCount++;
        this.recordTripCompletion(vehicle);
        continue;
      }
      if (!vehicle.exiting && vehicle.position >= ROAD_LENGTH + 20) {
        this.recordTripCompletion(vehicle);
        continue;
      }
      kept.push(vehicle);
    }
    this.vehicles = kept;

    while (this.completedTimes.length > 0 && this.time - this.completedTimes[0] > 60) {
      this.completedTimes.shift();
    }
  }
}

const simulation = new TrafficSimulation(ui);
